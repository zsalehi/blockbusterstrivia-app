import "server-only"
import { ADMIN_CONTACT_EMAIL } from "./contact"
import type { PoolClient } from "pg"
import { revalidatePath } from "next/cache"
import { query, withTransaction } from "./db"
import { emailLayout, emailShell, escapeHtml, sendEmail, sendEmailsPaced } from "./email"
import { isRegistrationOpen } from "./competition"
import {
  checkAmount,
  formatMoney,
  HOLD_MINUTES,
  needsConfirmation,
  normalizeReceipt,
  checkReceipt,
  paymentModeLabel,
  type PaymentMode,
  type ReceiptDetails,
} from "./payment-rules"
import { siteUrl } from "./site-url"
import { assertAdmin } from "./authz"
import { csvCell } from "./csv"
import { createPaymentLink, dashboardPaymentUrl, deletePaymentLinks, squareConfigured, verifyWebhookSignature } from "./square"
import type { SessionUser } from "./session"
import {
  issueRosterInvites,
  loadRosterForNotice,
  notifyAdmins,
  sendRosterEmails,
  spotsTaken,
  UserError,
  type RosterNotices,
} from "./team-service"

// Flow (docs/plans/paid-competitions.md):
//  1. registerTeam() creates the team as 'awaiting_payment' with a 60-minute hold.
//  2. startCheckout() makes a Square payment link for the amount the captain chose.
//  3. Square's webhook (handleSquareWebhook) is the only thing that marks a payment completed.
//     The redirect back from Square proves nothing.

type CheckoutTeam = {
  id: string
  name: string
  captain_user_id: string | null
  payment_status: string
  hold_expires_at: Date | null
  competition_id: string
  competition_title: string
  organization_id: string | null
  max_teams: number | null
  registration_opens: Date | null
  registration_closes: Date | null
  payment_mode: PaymentMode
  payment_min_cents: number | null
}

// ---------- captain actions ----------

export async function startCheckout(
  user: SessionUser,
  teamId: string,
  input: { amountCents: number; confirmed?: boolean; receipt?: ReceiptDetails | null }
): Promise<{ url: string }> {
  if (!squareConfigured()) throw new UserError(`Online payment isn’t set up yet. Please email ${ADMIN_CONTACT_EMAIL}.`)
  // Checked before anything is locked or written, so a typo costs nothing.
  const receipt = input.receipt ? normalizeReceipt(input.receipt) : null
  const receiptProblem = receipt && checkReceipt(receipt)
  if (receiptProblem) throw new UserError(receiptProblem)

  const prepared = await withTransaction(async (db) => {
    const team = (await db.query<CheckoutTeam>(
      `select t.id, t.name, t.captain_user_id, t.payment_status, t.hold_expires_at, t.competition_id,
              c.title as competition_title, c.organization_id, c.max_teams, c.registration_opens, c.registration_closes,
              c.payment_mode, c.payment_min_cents
         from teams t join competitions c on c.id = t.competition_id
        where t.id = $1`,
      [teamId]
    )).rows[0]
    if (!team) throw new UserError("Team not found.")
    if (team.captain_user_id !== user.id) throw new UserError("Only the team captain can pay.")
    if (team.payment_mode === "free") throw new UserError("This competition doesn’t take payments.")
    if (team.payment_status !== "awaiting_payment") throw new UserError("This team has already paid.")

    const amountProblem = checkAmount(input.amountCents, team.payment_min_cents!)
    if (amountProblem) throw new UserError(amountProblem)
    if (needsConfirmation(input.amountCents, team.payment_min_cents!) && !input.confirmed) {
      throw new UserError(`Please confirm the amount of ${formatMoney(input.amountCents)}.`)
    }
    // Only donations get tax receipts; an entry fee is a purchase.
    const r = team.payment_mode === "donation" ? receipt : null

    // Same lock as registration, so a renewed hold and a new registration can't both take the last spot.
    await db.query(`select pg_advisory_xact_lock(hashtext($1))`, [`register:${team.competition_id}`])
    await db.query(`select 1 from teams where id = $1 for update`, [team.id])

    const holdActive = !!team.hold_expires_at && team.hold_expires_at.getTime() > Date.now()
    if (!holdActive) {
      if (!isRegistrationOpen(team)) throw new UserError("Registration has closed, and your team’s hold ran out before payment.")
      if (team.max_teams !== null && (await spotsTaken(db, team.competition_id, team.id)) >= team.max_teams) {
        throw new UserError(`Sorry, the competition filled up after your hold ran out. Email ${ADMIN_CONTACT_EMAIL} if you think this is wrong.`)
      }
    }
    // Every checkout attempt gets a fresh 60-minute hold (or keeps the current one if it's longer).
    const { rows: holdRows } = await db.query<{ hold_expires_at: Date }>(
      `update teams set hold_expires_at = greatest(coalesce(hold_expires_at, now()), now() + make_interval(mins => $2))
        where id = $1 returning hold_expires_at`,
      [team.id, HOLD_MINUTES]
    )

    // Only the newest link should be payable: cancel earlier unpaid attempts.
    const { rows: old } = await db.query<{ square_payment_link_id: string | null }>(
      `update payments set status = 'canceled' where team_id = $1 and status = 'pending' returning square_payment_link_id`,
      [team.id]
    )
    const { rows: pay } = await db.query<{ id: string }>(
      `insert into payments (team_id, competition_id, organization_id, team_name, competition_title, payment_mode,
                             captain_user_id, captain_email, amount_cents, receipt_requested, receipt_name, receipt_email,
                             receipt_address, receipt_city, receipt_province, receipt_postal_code)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id`,
      [team.id, team.competition_id, team.organization_id, team.name, team.competition_title, team.payment_mode,
       user.id, user.email.toLowerCase(), input.amountCents, !!r, r?.name ?? null, r?.email ?? null,
       r?.address ?? null, r?.city ?? null, r?.province ?? null, r?.postalCode ?? null]
    )
    return { team, paymentId: pay[0].id, oldLinks: old.map((o) => o.square_payment_link_id), holdUntil: holdRows[0].hold_expires_at }
  })

  await deletePaymentLinks(prepared.oldLinks)

  const { team, paymentId } = prepared
  try {
    const link = await createPaymentLink({
      referenceId: paymentId,
      amountCents: input.amountCents,
      itemName: `${team.competition_title}: ${team.name} (${paymentModeLabel(team.payment_mode)})`,
      note: `BlockBusters ${paymentModeLabel(team.payment_mode).toLowerCase()} · team ${team.name} · ${team.competition_title}`,
      redirectUrl: `${siteUrl}/team?id=${team.id}&paid=1`,
      buyerEmail: user.email,
      metadata: { payment_id: paymentId, team_id: team.id, competition_id: team.competition_id, organization_id: team.organization_id ?? "" },
    })
    await query(
      `update payments set square_payment_link_id = $2, square_order_id = $3, checkout_url = $4 where id = $1`,
      [paymentId, link.id, link.orderId, link.url]
    )
    return { url: link.url }
  } catch (err) {
    console.error("Square payment link failed", err)
    await query(`update payments set status = 'failed' where id = $1 and status = 'pending'`, [paymentId])
    throw new UserError("We couldn’t reach Square to start the payment. Please try again in a minute.")
  }
}

// A captain can drop a team that hasn't paid yet, which frees its spot. Paid teams must ask an organizer.
export async function cancelUnpaidTeam(user: SessionUser, teamId: string): Promise<void> {
  const links = await withTransaction(async (db) => {
    const team = (await db.query<{ captain_user_id: string | null; payment_status: string }>(
      `select captain_user_id, payment_status from teams where id = $1 for update`,
      [teamId]
    )).rows[0]
    if (!team) throw new UserError("Team not found.")
    if (team.captain_user_id !== user.id) throw new UserError("Only the team captain can do that.")
    if (team.payment_status !== "awaiting_payment") {
      throw new UserError(`Paid teams can’t be withdrawn here. Contact the organizer or email ${ADMIN_CONTACT_EMAIL}.`)
    }
    const { rows } = await db.query<{ square_payment_link_id: string | null }>(
      `update payments set status = 'canceled' where team_id = $1 and status = 'pending' returning square_payment_link_id`,
      [teamId]
    )
    await db.query(`delete from teams where id = $1`, [teamId])
    return rows.map((r) => r.square_payment_link_id)
  })
  await deletePaymentLinks(links)
  revalidatePath("/teams")
  revalidatePath("/competitions", "layout")
}

// ---------- webhook ----------

type SquareMoney = { amount?: number; currency?: string }
type SquarePayment = {
  id: string
  order_id?: string
  status?: string
  amount_money?: SquareMoney
  // What the payer typed on Square's checkout. Square sends only the name in billing_address, never a street.
  buyer_email_address?: string
  billing_address?: { first_name?: string; last_name?: string }
}
type SquareEvent = {
  event_id?: string
  type?: string
  data?: { object?: { payment?: SquarePayment; refund?: { id: string; payment_id?: string; status?: string; amount_money?: SquareMoney } } }
}

type PaymentRow = {
  id: string
  team_id: string | null
  competition_id: string | null
  team_name: string
  competition_title: string
  payment_mode: PaymentMode
  captain_user_id: string | null
  captain_email: string
  amount_cents: number
  status: string
  refund_status: string
  square_payment_id: string | null
}

// Work to do once the transaction has committed (emails must never be sent for a rolled-back change).
type AfterCommit = (() => Promise<void>)[]

export type WebhookResult = { status: 200 | 401 | 400; body: string }

export async function handleSquareWebhook(rawBody: string, signature: string | null): Promise<WebhookResult> {
  if (!verifyWebhookSignature(rawBody, signature)) return { status: 401, body: "bad signature" }
  let event: SquareEvent
  try {
    event = JSON.parse(rawBody)
  } catch {
    return { status: 400, body: "bad json" }
  }
  if (!event.event_id || !event.type) return { status: 400, body: "missing event id" }

  const after: AfterCommit = []
  await withTransaction(async (db) => {
    // Square retries and can deliver an event twice: only the first insert does any work.
    const { rowCount } = await db.query(
      `insert into square_events (event_id, type, payload) values ($1, $2, $3) on conflict (event_id) do nothing`,
      [event.event_id, event.type, rawBody]
    )
    if (!rowCount) return

    const payment = event.data?.object?.payment
    const refund = event.data?.object?.refund
    if ((event.type === "payment.created" || event.type === "payment.updated") && payment) {
      await onPayment(db, payment, after)
    } else if ((event.type === "refund.created" || event.type === "refund.updated") && refund) {
      await onRefund(db, refund)
    }
  })
  for (const job of after) {
    try {
      await job()
    } catch (err) {
      console.error("Post-payment email failed", err)
    }
  }
  return { status: 200, body: "ok" }
}

async function onPayment(db: PoolClient, p: SquarePayment, after: AfterCommit) {
  if (!p.order_id) return
  // Payments from the Square store share this account: anything that isn't one of our orders is ignored.
  const row = (await db.query<PaymentRow>(
    `select id, team_id, competition_id, team_name, competition_title, payment_mode, captain_user_id, captain_email,
            amount_cents, status, refund_status, square_payment_id
       from payments where square_order_id = $1 for update`,
    [p.order_id]
  )).rows[0]
  if (!row) return

  if (!row.square_payment_id) await db.query(`update payments set square_payment_id = $2 where id = $1`, [row.id, p.id])
  // Who actually paid, as Square reports it: a cross-check for the tax receipt details, and the only
  // name and email we have when no receipt was asked for. Later events may fill in what earlier ones lacked.
  const payerName = [p.billing_address?.first_name, p.billing_address?.last_name].map((x) => x?.trim()).filter(Boolean).join(" ") || null
  const payerEmail = p.buyer_email_address?.trim().toLowerCase() || null
  if (payerName || payerEmail) {
    await db.query(
      `update payments set payer_name = coalesce($2, payer_name), payer_email = coalesce($3, payer_email) where id = $1`,
      [row.id, payerName, payerEmail]
    )
  }

  if (p.status === "COMPLETED" && row.status !== "completed") {
    await completePayment(db, { ...row, square_payment_id: p.id }, p.amount_money?.amount ?? row.amount_cents, after)
  } else if ((p.status === "FAILED" || p.status === "CANCELED") && row.status === "pending") {
    await db.query(`update payments set status = 'failed' where id = $1`, [row.id])
  }
}

async function completePayment(db: PoolClient, row: PaymentRow, paidCents: number, after: AfterCommit) {
  await db.query(
    `update payments set status = 'completed', paid_at = now(), amount_cents = $2 where id = $1`,
    [row.id, paidCents]
  )

  const flag = async (alert: "no_team" | "duplicate" | "over_capacity", refundDue: boolean, reason: string) => {
    await db.query(
      `update payments set alert = $2, refund_status = case when $3 then 'refund_due' else refund_status end,
              refund_due_at = case when $3 then now() else refund_due_at end, refund_reason = case when $3 then $4 else refund_reason end
        where id = $1`,
      [row.id, alert, refundDue, reason]
    )
    after.push(() => emailAdmins(alertEmail(row, paidCents, alert, reason)))
  }

  if (!row.team_id) {
    // The team was cancelled or cleaned up before the money arrived: nothing to give them, so refund.
    return flag("no_team", true, "Payment arrived after the team was cancelled.")
  }
  if (row.competition_id) await db.query(`select pg_advisory_xact_lock(hashtext($1))`, [`register:${row.competition_id}`])
  const team = (await db.query<{ id: string; name: string; competition_id: string; payment_status: string; hold_expires_at: Date | null; captain_user_id: string | null; max_teams: number | null }>(
    `select t.id, t.name, t.competition_id, t.payment_status, t.hold_expires_at, t.captain_user_id, c.max_teams
       from teams t join competitions c on c.id = t.competition_id where t.id = $1 for update of t`,
    [row.team_id]
  )).rows[0]
  if (!team) return flag("no_team", true, "Payment arrived after the team was cancelled.")
  if (team.payment_status === "paid" || team.payment_status === "paid_over_capacity") {
    return flag("duplicate", true, "The team had already paid; this is a second payment.")
  }

  const holdActive = !!team.hold_expires_at && team.hold_expires_at.getTime() > Date.now()
  const roomLeft = team.max_teams === null || (await spotsTaken(db, team.competition_id, team.id)) < team.max_teams
  if (!holdActive && !roomLeft) {
    await db.query(`update teams set payment_status = 'paid_over_capacity', hold_expires_at = null where id = $1`, [team.id])
    return flag("over_capacity", false, "Paid after the hold ran out and the competition had filled. Accept the team or remove it (which marks a refund due).")
  }

  await db.query(`update teams set payment_status = 'paid', hold_expires_at = null where id = $1`, [team.id])
  after.push(...await releaseTeam(db, team, row, paidCents))
}

// Payment cleared: invite the roster, send the receipt, and tell the registration list.
// Also used when an admin accepts an over-capacity team.
export async function releaseTeam(
  db: PoolClient,
  team: { id: string; name: string; competition_id: string; captain_user_id: string | null },
  row: Pick<PaymentRow, "captain_email" | "competition_title" | "payment_mode">,
  paidCents: number
): Promise<AfterCommit> {
  const notices: RosterNotices = await issueRosterInvites(db, team, team.captain_user_id ?? "")
  const roster = await loadRosterForNotice(db, team.id)
  const note = `Paid ${formatMoney(paidCents)} (${paymentModeLabel(row.payment_mode).toLowerCase()}) via Square.`
  return [
    () => sendEmail({ to: row.captain_email, ...receiptEmail(team, row, paidCents) }),
    () => sendRosterEmails({ teamName: team.name, competitionTitle: row.competition_title, captainEmail: row.captain_email, ...notices }),
    () => notifyAdmins({ teamId: team.id, teamName: team.name, comp: { id: team.competition_id, title: row.competition_title }, captainEmail: row.captain_email, members: roster, paidNote: note }),
  ]
}

async function onRefund(db: PoolClient, r: NonNullable<NonNullable<NonNullable<SquareEvent["data"]>["object"]>["refund"]>) {
  if (!r.payment_id) return
  await db.query(
    `insert into square_refunds (refund_id, square_payment_id, amount_cents, status, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (refund_id) do update set amount_cents = excluded.amount_cents, status = excluded.status, updated_at = now()`,
    [r.id, r.payment_id, r.amount_money?.amount ?? 0, r.status ?? "PENDING"]
  )
  // Recompute from every refund Square has told us about, so out-of-order events still end up right.
  await db.query(
    `update payments p set
        refunded_cents = s.total,
        refund_status = case
          when s.total >= p.amount_cents then 'refunded'
          when s.total > 0 then 'partially_refunded'
          else p.refund_status end
       from (select coalesce(sum(amount_cents) filter (where status = 'COMPLETED'), 0)::int as total
               from square_refunds where square_payment_id = $1) s
      where p.square_payment_id = $1`,
    [r.payment_id]
  )
}

// ---------- organizer / admin ----------

// Called by removeTeam before the team is deleted. Entry fees (and money that bought no spot) become
// "refund due"; donations stay as they are. Returns a line for the audit log and what to send afterwards.
export async function onTeamRemoved(db: PoolClient, teamId: string, actor: SessionUser): Promise<{ auditNote: string; after: AfterCommit }> {
  const team = (await db.query<{ payment_status: string }>(`select payment_status from teams where id = $1`, [teamId])).rows[0]
  const { rows: pending } = await db.query<{ square_payment_link_id: string | null }>(
    `update payments set status = 'canceled' where team_id = $1 and status = 'pending' returning square_payment_link_id`,
    [teamId]
  )
  const after: AfterCommit = [() => deletePaymentLinks(pending.map((p) => p.square_payment_link_id))]
  // Removing an over-capacity team is the admin's decision on that alert.
  await db.query(`update payments set alert_resolved_at = now() where team_id = $1 and alert = 'over_capacity' and alert_resolved_at is null`, [teamId])
  const { rows: paid } = await db.query<PaymentRow>(
    `select id, team_id, competition_id, team_name, competition_title, payment_mode, captain_user_id, captain_email,
            amount_cents, status, refund_status, square_payment_id
       from payments where team_id = $1 and status = 'completed'`,
    [teamId]
  )
  if (!paid.length) return { auditNote: "", after }

  const total = paid.reduce((n, p) => n + p.amount_cents, 0)
  const refundable = paid[0].payment_mode === "entry_fee" || team?.payment_status === "paid_over_capacity"
  if (!refundable) return { auditNote: ` (paid ${formatMoney(total)} donation, not refundable)`, after }

  const reason = `Team removed by ${actor.email}`
  await db.query(
    `update payments set refund_status = 'refund_due', refund_due_at = now(), refund_reason = $2
      where team_id = $1 and status = 'completed' and refund_status = 'none'`,
    [teamId, reason]
  )
  for (const p of paid) after.push(() => emailAdmins(refundDueEmail(p, reason)))
  return { auditNote: ` (paid ${formatMoney(total)}, refund due)`, after }
}

// An admin lets an over-capacity team in after all.
export async function acceptOverCapacityTeam(teamId: string): Promise<void> {
  const after = await withTransaction(async (db) => {
    const team = (await db.query<{ id: string; name: string; competition_id: string; captain_user_id: string | null; payment_status: string }>(
      `select id, name, competition_id, captain_user_id, payment_status from teams where id = $1 for update`,
      [teamId]
    )).rows[0]
    if (!team) throw new UserError("Team not found.")
    if (team.payment_status !== "paid_over_capacity") throw new UserError("This team isn’t waiting on a capacity decision.")
    const row = (await db.query<PaymentRow & { amount_cents: number }>(
      `select captain_email, competition_title, payment_mode, amount_cents from payments
        where team_id = $1 and status = 'completed' order by paid_at desc limit 1`,
      [teamId]
    )).rows[0]
    if (!row) throw new UserError("No completed payment found for this team.")
    await db.query(`update teams set payment_status = 'paid' where id = $1`, [teamId])
    await db.query(`update payments set alert_resolved_at = now() where team_id = $1 and alert = 'over_capacity'`, [teamId])
    return releaseTeam(db, team, row, row.amount_cents)
  })
  for (const job of after) await job().catch((err) => console.error("Post-accept email failed", err))
}

export async function resolveAlert(paymentId: string): Promise<void> {
  await query(`update payments set alert_resolved_at = now() where id = $1 and alert is not null`, [paymentId])
}

export { dashboardPaymentUrl }

// Every completed donation, for Volunteers for Humanity to issue tax receipts from. Rows with no receipt
// details are kept (marked "no") so the totals reconcile with Square; refunds are listed so they're skipped.
export async function taxReceiptsCsv(actor: SessionUser): Promise<string> {
  await assertAdmin(actor)
  const rows = await query<Record<string, unknown>>(
    `select to_char(paid_at at time zone 'America/Toronto', 'YYYY-MM-DD') as paid_on,
            case when receipt_requested then 'yes' else 'no' end as receipt_requested,
            receipt_name, receipt_email, receipt_address, receipt_city, receipt_province, receipt_postal_code,
            to_char(amount_cents / 100.0, 'FM999990.00') as amount, refund_status,
            to_char(refunded_cents / 100.0, 'FM999990.00') as refunded,
            competition_title, team_name, payer_name, payer_email, captain_email, square_payment_id
       from payments where status = 'completed' and payment_mode = 'donation'
      order by paid_at`
  )
  const header = ["Paid on", "Receipt requested", "Donor name", "Donor email", "Street address", "City", "Province", "Postal code",
    "Amount (CAD)", "Refund status", "Refunded (CAD)", "Competition", "Team", "Payer name (Square)", "Payer email (Square)",
    "Captain email", "Square payment ID"]
  const lines = [header, ...rows.map((r) => Object.values(r))]
  return lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n"
}

// ---------- emails ----------

async function platformAdminEmails(): Promise<string[]> {
  const rows = await query<{ email: string }>(
    `select u.email from "user" u join profiles p on p.id = u.id where p.role = 'admin' order by u.email`
  )
  return rows.map((r) => r.email)
}

async function emailAdmins(msg: { subject: string; html: string }) {
  const to = await platformAdminEmails()
  await sendEmailsPaced(to.map((addr) => ({ to: addr, ...msg })))
}

function receiptEmail(team: { id: string; name: string }, row: Pick<PaymentRow, "competition_title" | "payment_mode">, paidCents: number) {
  return {
    subject: `Payment received: ${team.name} is registered`,
    html: emailLayout(
      "You’re registered",
      `We received your ${paymentModeLabel(row.payment_mode).toLowerCase()} of ${formatMoney(paidCents)} for “${team.name}” in ${row.competition_title}. Your teammates’ invites are on their way. Square emails a separate receipt for your records.`,
      "View your team",
      `${siteUrl}/team?id=${team.id}`
    ),
  }
}

function link(url: string, label: string) {
  return `<a href="${escapeHtml(url)}" style="color:#3481b5">${escapeHtml(label)}</a>`
}
const adminLink = (path: string, label: string) => link(siteUrl + path, label)

function refundDueEmail(p: PaymentRow, reason: string) {
  const square = p.square_payment_id ? link(dashboardPaymentUrl(p.square_payment_id), "Open the payment in Square") : ""
  return {
    subject: `[Refund due] ${p.team_name}: ${formatMoney(p.amount_cents)}`,
    html: emailShell({
      heading: "Refund due",
      preheader: `${p.team_name} was removed from ${p.competition_title}`,
      footer: "Sent to platform admins. Refunds are issued in the Square Dashboard; the site marks them refunded automatically once Square confirms.",
      content: `<p style="margin:0 0 16px"><b>Team:</b> ${escapeHtml(p.team_name)}<br><b>Competition:</b> ${escapeHtml(p.competition_title)}<br>
        <b>Captain:</b> ${escapeHtml(p.captain_email)}<br><b>Amount:</b> ${formatMoney(p.amount_cents)} (${escapeHtml(paymentModeLabel(p.payment_mode))})<br>
        <b>Why:</b> ${escapeHtml(reason)}</p>
        <p style="margin:0">${square ? `${square} · ` : ""}${adminLink("/admin/payments", "Refunds due in the admin portal")}</p>`,
    }),
  }
}

function alertEmail(p: PaymentRow, paidCents: number, alert: string, reason: string) {
  const title = alert === "over_capacity" ? "Paid team over capacity" : alert === "duplicate" ? "Duplicate payment" : "Payment with no team"
  return {
    subject: `[Payments] ${title}: ${p.team_name} (${formatMoney(paidCents)})`,
    html: emailShell({
      heading: title,
      preheader: reason,
      footer: "Sent to platform admins.",
      content: `<p style="margin:0 0 16px"><b>Team:</b> ${escapeHtml(p.team_name)}<br><b>Competition:</b> ${escapeHtml(p.competition_title)}<br>
        <b>Captain:</b> ${escapeHtml(p.captain_email)}<br><b>Amount:</b> ${formatMoney(paidCents)}</p>
        <p style="margin:0 0 16px">${escapeHtml(reason)}</p>
        <p style="margin:0">${adminLink("/admin/payments", "Review in the admin portal")}</p>`,
    }),
  }
}
