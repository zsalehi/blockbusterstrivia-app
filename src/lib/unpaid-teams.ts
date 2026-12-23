import "server-only"
import type { PoolClient } from "pg"
import { revalidatePath } from "next/cache"
import { pool, query, withTransaction } from "./db"
import { emailLayout, sendEmail } from "./email"
import { siteUrl } from "./site-url"
import { formatDate } from "./tz"
import { ADMIN_CONTACT_EMAIL } from "./contact"
import { REMIND_AFTER_HOURS, REMOVE_AFTER_REMINDER_HOURS } from "./unpaid-rules"

// Unpaid teams in paid competitions (decided 2026-12-23):
//   - 24 hours after registering, a team that still hasn't paid gets a reminder email.
//   - 48 hours after that reminder, if it still hasn't paid, the team is archived: its live row and
//     roster are deleted (freeing the team name, the captain and every player on it) and a minimal
//     record is kept in archived_teams.
// A captain in the middle of paying (hold still active) is left alone until the hold runs out.
// runUnpaidTeamJob() is called hourly (src/instrumentation.ts → /api/jobs/unpaid-teams).


export type ArchiveReason = "unpaid_expired" | "unpaid_replaced"

// Copy the teams into archived_teams, cancel their unpaid checkout links and delete them.
// Runs inside the caller's transaction. Returns the Square payment links to delete after commit.
export async function archiveTeams(db: PoolClient, teamIds: string[], reason: ArchiveReason): Promise<(string | null)[]> {
  if (!teamIds.length) return []
  await db.query(
    `insert into archived_teams (id, competition_id, team_name, captain_user_id, captain_email, registered_at, reminder_sent_at, reason, roster)
     select t.id, t.competition_id, t.name, t.captain_user_id, u.email, t.created_at, t.unpaid_reminder_sent_at, $2,
            coalesce((select jsonb_agg(jsonb_build_object('full_name', m.full_name, 'role', m.role, 'email', m.member_email) order by m.created_at)
                        from team_members m where m.team_id = t.id), '[]')
       from teams t left join "user" u on u.id = t.captain_user_id
      where t.id = any($1)
     on conflict (id) do nothing`,
    [teamIds, reason]
  )
  const { rows } = await db.query<{ square_payment_link_id: string | null }>(
    `update payments set status = 'canceled' where team_id = any($1) and status = 'pending' returning square_payment_link_id`,
    [teamIds]
  )
  await db.query(`delete from teams where id = any($1)`, [teamIds])
  return rows.map((r) => r.square_payment_link_id)
}

async function systemAudit(action: string, target: string, detail: string) {
  await query(`insert into audit_log (actor_id, actor_email, action, target, detail) values (null, 'system', $1, $2, $3)`, [action, target, detail])
}

function reminderEmail(t: { id: string; name: string; competition_title: string }, deadline: Date) {
  return {
    subject: `Payment still needed: ${t.name} isn’t registered yet`,
    html: emailLayout(
      "Your team isn’t registered yet",
      `You started registering “${t.name}” for ${t.competition_title}, but the payment wasn’t completed, so your spot isn’t reserved. Complete the payment by ${formatDate(deadline, "dateTime")} (Toronto time) to register, as long as spots remain. After that, your team will be removed automatically and your teammates will be free to join other teams.`,
      "Complete payment",
      `${siteUrl}/team?id=${t.id}`,
      { note: `Changed your mind? You can cancel the team from the same page. Questions? Email ${ADMIN_CONTACT_EMAIL}.` }
    ),
  }
}

function removedEmail(t: { name: string; competition_id: string; competition_title: string }) {
  return {
    subject: `${t.name} was removed from ${t.competition_title}`,
    html: emailLayout(
      "Your team was removed",
      `“${t.name}” was removed from ${t.competition_title} because the payment wasn’t completed. Nobody was charged. If you still want to play, you can register again while registration is open and spots remain.`,
      "View the competition",
      `${siteUrl}/competitions/${t.competition_id}`,
      { note: `Questions? Email ${ADMIN_CONTACT_EMAIL}.` }
    ),
  }
}

type Candidate = { id: string; name: string; competition_id: string; competition_title: string; captain_email: string | null }

const UNPAID_AND_IDLE = `t.payment_status = 'awaiting_payment' and not coalesce(t.hold_expires_at > now(), false)`

async function sendReminders(): Promise<number> {
  const due = await query<Candidate>(
    `select t.id, t.name, t.competition_id, c.title as competition_title, u.email as captain_email
       from teams t join competitions c on c.id = t.competition_id left join "user" u on u.id = t.captain_user_id
      where ${UNPAID_AND_IDLE} and t.unpaid_reminder_sent_at is null
        and t.created_at <= now() - make_interval(hours => $1)
      order by t.created_at`,
    [REMIND_AFTER_HOURS]
  )
  let sent = 0
  for (const t of due) {
    // The deadline in the email is computed before sending; the stored time is set after, so the
    // real removal can only be later than the time we promised, never earlier.
    const deadline = new Date(Date.now() + REMOVE_AFTER_REMINDER_HOURS * 3_600_000)
    if (t.captain_email) {
      try {
        await sendEmail({ to: t.captain_email, ...reminderEmail(t, deadline) })
      } catch (err) {
        // Not marked as reminded, so it's retried next hour and the 48-hour clock doesn't start without an email.
        console.error(`[unpaid-teams] reminder failed for team ${t.id}`, err)
        continue
      }
    }
    // No captain account left (deleted user): nobody to remind, so the clock just starts.
    await query(
      `update teams set unpaid_reminder_sent_at = now() where id = $1 and payment_status = 'awaiting_payment' and unpaid_reminder_sent_at is null`,
      [t.id]
    )
    await systemAudit("team.unpaid_reminder", t.competition_id, `${t.name}${t.captain_email ? "" : " (no captain email)"}`)
    sent++
  }
  return sent
}

async function archiveExpired(): Promise<number> {
  const due = await query<{ id: string }>(
    `select t.id from teams t
      where ${UNPAID_AND_IDLE} and t.unpaid_reminder_sent_at <= now() - make_interval(hours => $1)`,
    [REMOVE_AFTER_REMINDER_HOURS]
  )
  let archived = 0
  for (const { id } of due) {
    // One transaction per team, re-checked under a row lock: a payment can land between the select and here.
    const result = await withTransaction(async (db) => {
      const { rows } = await db.query<Candidate>(
        `select t.id, t.name, t.competition_id, c.title as competition_title, u.email as captain_email
           from teams t join competitions c on c.id = t.competition_id left join "user" u on u.id = t.captain_user_id
          where t.id = $1 and ${UNPAID_AND_IDLE} and t.unpaid_reminder_sent_at <= now() - make_interval(hours => $2)
          for update of t`,
        [id, REMOVE_AFTER_REMINDER_HOURS]
      )
      if (!rows[0]) return null
      const links = await archiveTeams(db, [id], "unpaid_expired")
      return { team: rows[0], links }
    })
    if (!result) continue
    archived++
    const { team, links } = result
    await systemAudit("team.archive_unpaid", team.competition_id, team.name)
    const { deletePaymentLinks } = await import("./square")
    await deletePaymentLinks(links).catch((err) => console.error("[unpaid-teams] deleting payment links", err))
    if (team.captain_email) {
      await sendEmail({ to: team.captain_email, ...removedEmail(team) }).catch((err) =>
        console.error(`[unpaid-teams] removal notice failed for team ${team.id}`, err)
      )
    }
    revalidatePath(`/competitions/${team.competition_id}`)
  }
  return archived
}

// Safe to call any number of times, from any number of processes: a session-level advisory lock
// means only one run does the work, and everything it does is keyed on database state.
export async function runUnpaidTeamJob(): Promise<{ skipped: true } | { skipped: false; reminded: number; archived: number }> {
  const lock = await pool.connect()
  try {
    const { rows } = await lock.query<{ ok: boolean }>(`select pg_try_advisory_lock(hashtext('job:unpaid-teams')) as ok`)
    if (!rows[0].ok) return { skipped: true }
    try {
      const archived = await archiveExpired()
      const reminded = await sendReminders()
      if (archived || reminded) revalidatePath("/organizer", "layout")
      return { skipped: false, reminded, archived }
    } finally {
      await lock.query(`select pg_advisory_unlock(hashtext('job:unpaid-teams'))`)
    }
  } finally {
    lock.release()
  }
}
