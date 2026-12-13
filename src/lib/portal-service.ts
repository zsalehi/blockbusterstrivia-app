import "server-only"
import type { PoolClient } from "pg"
import { revalidatePath } from "next/cache"
import { isUniqueViolation, query, queryOne, withTransaction } from "./db"
import {
  assertAdmin,
  assertCompetitionAccess,
  assertOrgAccess,
  audit,
  loadViewer,
  UUID_RE,
  type OrgRole,
} from "./authz"
import { MAX_PAYMENT_CENTS, PAYMENT_MODES, formatMoney, parseDollars, type PaymentMode } from "./payment-rules"
import { onTeamRemoved } from "./payment-service"
import { UserError } from "./team-service"
import { MAX_DAYS, MAX_DAY_HOURS } from "./attendance-rules"
import { LOCATION_TYPES, normalizePostalCode, type CompetitionLocation, type LocationType } from "./location"
import type { SessionUser } from "./session"

const norm = (e: unknown) => String(e ?? "").trim().toLowerCase()
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v)

function revalidatePublic() {
  revalidatePath("/competitions")
  revalidatePath("/teams")
}

// ---------- organizations ----------

export type OrgInput = { name?: string; slug?: string; description?: string; ownerEmail?: string }

function cleanOrg(input: OrgInput) {
  const name = String(input.name ?? "").trim().slice(0, 100)
  if (!name) throw new UserError("Give the organization a name.")
  const slug = String(input.slug ?? "").trim().toLowerCase()
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 60) {
    throw new UserError("The short name can only use lowercase letters, numbers and dashes.")
  }
  const description = String(input.description ?? "").trim().slice(0, 500) || null
  return { name, slug, description }
}

async function userIdByEmail(email: string): Promise<string> {
  const row = await queryOne<{ id: string }>(`select id from "user" where lower(email) = $1`, [email])
  if (!row) {
    throw new UserError(`There’s no account for ${email} yet. Ask them to log in once at /login, then add them here.`)
  }
  return row.id
}

export async function createOrganization(actor: SessionUser, input: OrgInput) {
  await assertAdmin(actor)
  const org = cleanOrg(input)
  const ownerEmail = norm(input.ownerEmail)
  const ownerId = ownerEmail ? await userIdByEmail(ownerEmail) : null
  try {
    const id = await withTransaction(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `insert into organizations (name, slug, description) values ($1, $2, $3) returning id`,
        [org.name, org.slug, org.description]
      )
      if (ownerId) {
        await c.query(`insert into organization_members (organization_id, user_id, role) values ($1, $2, 'owner')`, [
          rows[0].id,
          ownerId,
        ])
      }
      return rows[0].id
    })
    await audit(actor, "organization.create", org.slug, ownerEmail || undefined)
    return { id }
  } catch (err) {
    if (isUniqueViolation(err)) throw new UserError("That short name is already taken.")
    throw err
  }
}

export async function updateOrganization(actor: SessionUser, orgId: string, input: OrgInput) {
  if (!isUuid(orgId)) throw new UserError("Organization not found.")
  await assertOrgAccess(actor, orgId, true)
  const org = cleanOrg(input)
  try {
    const res = await query(`update organizations set name = $2, slug = $3, description = $4 where id = $1 returning id`, [
      orgId,
      org.name,
      org.slug,
      org.description,
    ])
    if (!res.length) throw new UserError("Organization not found.")
  } catch (err) {
    if (isUniqueViolation(err)) throw new UserError("That short name is already taken.")
    throw err
  }
  await audit(actor, "organization.update", org.slug)
}

export async function deleteOrganization(actor: SessionUser, orgId: string) {
  await assertAdmin(actor)
  if (!isUuid(orgId)) throw new UserError("Organization not found.")
  const org = await queryOne<{ slug: string; n: number }>(
    `select o.slug, (select count(*)::int from competitions c where c.organization_id = o.id) as n
       from organizations o where o.id = $1`,
    [orgId]
  )
  if (!org) throw new UserError("Organization not found.")
  if (org.n > 0) throw new UserError("This organization still has competitions. Delete or move them first.")
  await query(`delete from organizations where id = $1`, [orgId])
  await audit(actor, "organization.delete", org.slug)
}

export async function addOrgMember(actor: SessionUser, orgId: string, email: string, role: OrgRole) {
  if (!isUuid(orgId)) throw new UserError("Organization not found.")
  if (role !== "owner" && role !== "manager") throw new UserError("Choose a role.")
  await assertOrgAccess(actor, orgId, true)
  const e = norm(email)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new UserError("Enter a valid email address.")
  const userId = await userIdByEmail(e)
  await query(
    `insert into organization_members (organization_id, user_id, role) values ($1, $2, $3)
     on conflict (organization_id, user_id) do update set role = excluded.role`,
    [orgId, userId, role]
  )
  await audit(actor, "organization.member_set", orgId, `${e} as ${role}`)
}

export async function removeOrgMember(actor: SessionUser, orgId: string, userId: string) {
  if (!isUuid(orgId) || !isUuid(userId)) throw new UserError("Member not found.")
  await assertOrgAccess(actor, orgId, true)
  await withTransaction(async (c) => {
    // Serialise membership changes so two owners can't remove each other at once.
    await c.query(`select 1 from organizations where id = $1 for update`, [orgId])
    const { rows } = await c.query<{ user_id: string; role: string }>(
      `select user_id, role from organization_members where organization_id = $1`,
      [orgId]
    )
    const target = rows.find((r) => r.user_id === userId)
    if (!target) throw new UserError("That person isn’t a member.")
    if (target.role === "owner" && rows.filter((r) => r.role === "owner").length === 1) {
      throw new UserError("An organization needs at least one owner.")
    }
    await c.query(`delete from organization_members where organization_id = $1 and user_id = $2`, [orgId, userId])
  })
  await audit(actor, "organization.member_remove", orgId, userId)
}

// ---------- platform users ----------

export async function setPlatformRole(actor: SessionUser, userId: string, role: "admin" | "player") {
  await assertAdmin(actor)
  if (!isUuid(userId)) throw new UserError("User not found.")
  if (role !== "admin" && role !== "player") throw new UserError("Choose a role.")
  if (userId === actor.id) throw new UserError("You can’t change your own role.")
  const res = await query<{ id: string }>(`update profiles set role = $2 where id = $1 returning id`, [userId, role])
  if (!res.length) throw new UserError("User not found.")
  await audit(actor, "user.set_role", userId, role)
}

// ---------- user accounts ----------

// Why an account can't be deleted, or null if it can. Deleting a "user" row cascades:
// it would silently drop the person from rosters (team_members.user_id is on delete cascade)
// and leave teams without a captain, so linked accounts must be unlinked by hand first.
export const USER_BLOCKER_SQL = `case
    when coalesce(p.role, 'player') in ('admin', 'organizer') then 'Platform admin or organizer'
    when exists (select 1 from teams t where t.captain_user_id = u.id) then 'Captain of a team'
    when exists (select 1 from team_members tm where tm.user_id = u.id) then 'On a team roster'
    when exists (select 1 from organization_members om where om.user_id = u.id) then 'Member of an organization'
  end`

// "Unused": nothing links to it, no profile details were ever filled in, and it is over a day old,
// so a real person who is mid-registration is never caught. Deleting one loses nothing: if a real
// person owns that email, their next login simply creates a fresh account.
export const UNUSED_USER_SQL = `(${USER_BLOCKER_SQL}) is null
    and p.full_name is null and p.phone is null and p.date_of_birth is null
    and u."createdAt" < now() - interval '24 hours'`

async function deleteUserRows(db: PoolClient, ids: string[], emails: string[]) {
  // Unused magic links for these emails (value is JSON holding the email).
  for (const email of emails) {
    await db.query(
      `delete from verification where strpos(value, '"type":"magic-link"') > 0 and strpos(lower(value), $1) > 0`,
      [`"email":${JSON.stringify(email.toLowerCase())}`]
    )
  }
  // Sessions, accounts and profiles cascade from "user".
  await db.query(`delete from "user" where id = any($1::uuid[])`, [ids])
}

export async function deleteUser(actor: SessionUser, userId: string) {
  await assertAdmin(actor)
  if (!isUuid(userId)) throw new UserError("User not found.")
  if (userId === actor.id) throw new UserError("You can’t delete your own account here.")
  const email = await withTransaction(async (db) => {
    const { rows: [row] } = await db.query<{ email: string; blocker: string | null }>(
      `select u.email, ${USER_BLOCKER_SQL} as blocker
         from "user" u left join profiles p on p.id = u.id
        where u.id = $1 for update of u`,
      [userId]
    )
    if (!row) throw new UserError("User not found.")
    if (row.blocker) throw new UserError(`Can’t delete: ${row.blocker.toLowerCase()}. Remove that first.`)
    await deleteUserRows(db, [userId], [row.email])
    return row.email
  })
  await audit(actor, "user.delete", userId, email)
  revalidatePath("/admin/users")
}

// Deletes every unused account. The rule is re-checked here in one statement, so the
// list the admin saw can't be stale or tampered with.
export async function purgeUnusedUsers(actor: SessionUser): Promise<number> {
  await assertAdmin(actor)
  const deleted = await withTransaction(async (db) => {
    const { rows } = await db.query<{ id: string; email: string }>(
      `select u.id, u.email from "user" u left join profiles p on p.id = u.id
        where u.id <> $1 and ${UNUSED_USER_SQL}
        for update of u`,
      [actor.id]
    )
    if (rows.length) await deleteUserRows(db, rows.map((r) => r.id), rows.map((r) => r.email))
    return rows
  })
  if (deleted.length) {
    await audit(actor, "user.purge_unused", `${deleted.length} accounts`, deleted.map((r) => r.email).join(", ").slice(0, 2000))
  }
  revalidatePath("/admin/users")
  return deleted.length
}

// ---------- competitions ----------

export const STATUSES = ["upcoming", "active", "complete"] as const
export const FORMATS = ["single_elim", "double_elim", "groups", "swiss", "custom"] as const

export type CompetitionInput = {
  title?: string
  description?: string
  status?: string
  format?: string
  max_teams?: string
  min_age?: string
  max_age?: string
  registration_opens?: string | null
  registration_closes?: string | null
  // Event days; competitions.start_at / end_at are worked out from these.
  days?: DayInput[]
  location_type?: string
  venue_name?: string
  address_line?: string
  city?: string
  postal_code?: string
  location_notes?: string
  rules_text?: string
  rules_url?: string
  // Payment settings: only platform admins can change these; ignored for everyone else.
  payment_mode?: string
  payment_min?: string
  payment_suggested_1?: string
  payment_suggested_2?: string
  payment_purpose?: string
}

type CleanPayment = { payment_mode: PaymentMode; payment_min_cents: number | null; payment_suggested_cents: number[]; payment_purpose: string | null }

function cleanPayment(input: CompetitionInput): CleanPayment {
  const payment_mode = String(input.payment_mode ?? "free") as PaymentMode
  if (!PAYMENT_MODES.includes(payment_mode)) throw new UserError("Choose free, donation or entry fee.")
  if (payment_mode === "free") return { payment_mode, payment_min_cents: null, payment_suggested_cents: [], payment_purpose: null }

  const min = parseDollars(input.payment_min)
  if (!min.ok) throw new UserError(`Minimum payment: ${min.error}`)
  if (min.cents < 100 || min.cents > MAX_PAYMENT_CENTS) throw new UserError(`The minimum payment must be between $1 and ${formatMoney(MAX_PAYMENT_CENTS)}.`)

  const suggested: number[] = []
  for (const [label, raw] of [["Suggested amount 2", input.payment_suggested_1], ["Suggested amount 3", input.payment_suggested_2]] as const) {
    if (!String(raw ?? "").trim()) continue
    const v = parseDollars(raw)
    if (!v.ok) throw new UserError(`${label}: ${v.error}`)
    if (v.cents <= min.cents) throw new UserError(`${label} must be more than the minimum (${formatMoney(min.cents)}).`)
    if (v.cents > MAX_PAYMENT_CENTS) throw new UserError(`${label} can’t be more than ${formatMoney(MAX_PAYMENT_CENTS)}.`)
    if (suggested.includes(v.cents)) throw new UserError("The suggested amounts must be different from each other.")
    suggested.push(v.cents)
  }

  const payment_purpose = text(input.payment_purpose, 500)
  if (!payment_purpose) throw new UserError("Say where the money goes. Teams see this before they pay.")
  return { payment_mode, payment_min_cents: min.cents, payment_suggested_cents: suggested.sort((a, b) => a - b), payment_purpose }
}

async function savePayment(competitionId: string, p: CleanPayment) {
  await query(
    `update competitions set payment_mode = $2, payment_min_cents = $3, payment_suggested_cents = $4, payment_purpose = $5 where id = $1`,
    [competitionId, p.payment_mode, p.payment_min_cents, p.payment_suggested_cents, p.payment_purpose]
  )
}

export type DayInput = { id?: string; label?: string; starts_at?: string | null; ends_at?: string | null }
type CleanDay = { id: string | null; label: string; starts_at: Date; ends_at: Date }

// Validates the event days and sorts them by start. An empty list means "dates to be announced".
function cleanDays(raw: DayInput[] | undefined): CleanDay[] {
  const list = Array.isArray(raw) ? raw : []
  if (list.length > MAX_DAYS) throw new UserError(`A competition can have at most ${MAX_DAYS} days.`)
  const days = list.map((d, i) => {
    const label = String(d.label ?? "").trim().slice(0, 60) || `Day ${i + 1}`
    const starts_at = cleanDate(`${label} start`, d.starts_at)
    const ends_at = cleanDate(`${label} end`, d.ends_at)
    if (!starts_at || !ends_at) throw new UserError(`Give “${label}” a date, a start time and an end time.`)
    if (ends_at <= starts_at) throw new UserError(`“${label}” has to end after it starts.`)
    if (ends_at.getTime() - starts_at.getTime() > MAX_DAY_HOURS * 3600_000) {
      throw new UserError(`“${label}” is longer than ${MAX_DAY_HOURS} hours. Split it into separate days.`)
    }
    const id = typeof d.id === "string" && isUuid(d.id) ? d.id : null
    return { id, label, starts_at, ends_at }
  })
  days.sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime())
  for (let i = 1; i < days.length; i++) {
    if (days[i].starts_at < days[i - 1].ends_at) {
      throw new UserError(`“${days[i - 1].label}” and “${days[i].label}” overlap.`)
    }
  }
  return days
}

// Replaces a competition's days, keeping the ids (and so the attendance) of days that stay.
async function saveDays(db: PoolClient, competitionId: string, days: CleanDay[]) {
  const existing = (await db.query<{ id: string; label: string; checked_in: number }>(
    `select d.id, d.label, (select count(*)::int from attendance a where a.day_id = d.id) as checked_in
       from competition_days d where d.competition_id = $1`,
    [competitionId]
  )).rows
  const keep = new Set(days.map((d) => d.id).filter(Boolean))
  for (const old of existing) {
    if (keep.has(old.id)) continue
    if (old.checked_in > 0) {
      throw new UserError(`Attendance has already been taken for “${old.label}”, so it can’t be removed. You can still change its date and times.`)
    }
    await db.query(`delete from competition_days where id = $1`, [old.id])
  }
  const known = new Set(existing.map((d) => d.id))
  for (const d of days) {
    if (d.id && known.has(d.id)) {
      await db.query(`update competition_days set label = $2, starts_at = $3, ends_at = $4 where id = $1`, [d.id, d.label, d.starts_at, d.ends_at])
    } else {
      await db.query(`insert into competition_days (competition_id, label, starts_at, ends_at) values ($1, $2, $3, $4)`, [competitionId, d.label, d.starts_at, d.ends_at])
    }
  }
}

function cleanDate(label: string, v: string | null | undefined): Date | null {
  if (!v) return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) throw new UserError(`${label} isn’t a valid date.`)
  return d
}

function cleanAge(label: string, raw: string | undefined): number | null {
  const s = String(raw ?? "").trim()
  if (!s) return null
  const n = Number(s)
  if (!Number.isInteger(n) || n < 1 || n > 99) throw new UserError(`${label} must be a whole number between 1 and 99, or left blank for no limit.`)
  return n
}

function text(raw: string | undefined, max: number): string | null {
  return String(raw ?? "").trim().slice(0, max) || null
}

// requireAddress: true for new competitions, and for existing ones that already have an address saved.
function cleanLocation(input: CompetitionInput, requireAddress: boolean): CompetitionLocation {
  const location_type = String(input.location_type ?? "in_person") as LocationType
  if (!LOCATION_TYPES.includes(location_type)) throw new UserError("Choose in person or online.")
  const loc: CompetitionLocation = {
    location_type,
    venue_name: text(input.venue_name, 150),
    address_line: text(input.address_line, 200),
    city: text(input.city, 100),
    postal_code: normalizePostalCode(String(input.postal_code ?? "").slice(0, 20)),
    location_notes: text(input.location_notes, 1000),
  }

  if (location_type === "online") {
    // Don't keep a stale address around that could resurface if the type is switched back.
    // location_notes stays: for online competitions it's the "How to join" text.
    return { ...loc, venue_name: null, address_line: null, city: null, postal_code: null }
  }
  if (requireAddress) {
    if (!loc.venue_name) throw new UserError("Add the venue name.")
    if (!loc.address_line) throw new UserError("Add the venue’s street address.")
    if (!loc.city) throw new UserError("Add the city.")
  }

  return loc
}

// A link to the competition's rules document (Google Doc, PDF...). https only, so it can't be a javascript: link.
function cleanRulesUrl(raw: unknown): string | null {
  const value = String(raw ?? "").trim()
  if (!value) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new UserError("The rules document link doesn’t look like a web address. Paste the full link, starting with https://.")
  }
  if (url.protocol !== "https:") throw new UserError("The rules document link must start with https://.")
  if (value.length > 1000) throw new UserError("The rules document link is too long.")
  return url.toString()
}

function cleanCompetition(input: CompetitionInput, requireAddress: boolean) {
  const title = String(input.title ?? "").trim().slice(0, 150)
  if (!title) throw new UserError("Give the competition a title.")
  const description = String(input.description ?? "").trim().slice(0, 4000) || null
  const status = String(input.status ?? "upcoming")
  if (!(STATUSES as readonly string[]).includes(status)) throw new UserError("Choose a valid status.")
  const format = String(input.format ?? "single_elim")
  if (!(FORMATS as readonly string[]).includes(format)) throw new UserError("Choose a valid format.")

  const rawMax = String(input.max_teams ?? "").trim()
  let max_teams: number | null = null
  if (rawMax) {
    max_teams = Number(rawMax)
    if (!Number.isInteger(max_teams) || max_teams < 1 || max_teams > 1000) {
      throw new UserError("Maximum teams must be a whole number between 1 and 1000, or left blank for no limit.")
    }
  }

  const min_age = cleanAge("Minimum age", input.min_age)
  const max_age = cleanAge("Maximum age", input.max_age)
  if (min_age !== null && max_age !== null && min_age > max_age) throw new UserError("Minimum age can’t be higher than maximum age.")

  const registration_opens = cleanDate("Registration opens", input.registration_opens)
  const registration_closes = cleanDate("Registration closes", input.registration_closes)
  const days = cleanDays(input.days)
  const start_at = days[0]?.starts_at ?? null
  const end_at = days.at(-1)?.ends_at ?? null
  if (!!registration_opens !== !!registration_closes) {
    throw new UserError("Set both registration dates, or leave both blank for always-open registration.")
  }
  if (registration_opens && registration_closes && registration_closes <= registration_opens) {
    throw new UserError("Registration must close after it opens.")
  }

  const loc = cleanLocation(input, requireAddress)

  const rules_text = String(input.rules_text ?? "").trim().slice(0, 5000) || null
  const rules_url = cleanRulesUrl(input.rules_url)

  return { title, description, status, format, max_teams, min_age, max_age, registration_opens, registration_closes, start_at, end_at, days, ...loc, rules_text, rules_url }
}

const COMP_COLS = `title, description, status, format, max_teams, min_age, max_age, registration_opens, registration_closes, start_at, end_at,
  location_type, venue_name, address_line, city, postal_code, location_notes, rules_text, rules_url`

export async function createCompetition(actor: SessionUser, orgId: string, input: CompetitionInput) {
  if (!isUuid(orgId)) throw new UserError("Choose an organization.")
  const viewer = await assertOrgAccess(actor, orgId)
  const c = cleanCompetition(input, true)
  const payment = viewer.isAdmin && input.payment_mode !== undefined ? cleanPayment(input) : null
  const row = await withTransaction(async (db) => {
    const r = (await db.query<{ id: string }>(
      `insert into competitions (organization_id, created_by, ${COMP_COLS})
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21) returning id`,
      [orgId, actor.id, c.title, c.description, c.status, c.format, c.max_teams, c.min_age, c.max_age, c.registration_opens, c.registration_closes, c.start_at, c.end_at,
       c.location_type, c.venue_name, c.address_line, c.city, c.postal_code, c.location_notes, c.rules_text, c.rules_url]
    )).rows[0]
    await saveDays(db, r.id, c.days)
    return r
  })
  if (payment) await savePayment(row!.id, payment)
  await audit(actor, "competition.create", row!.id, c.title + (payment && payment.payment_mode !== "free" ? ` (${payment.payment_mode}, min ${formatMoney(payment.payment_min_cents!)})` : ""))
  revalidatePublic()
  return { id: row!.id }
}

export async function updateCompetition(actor: SessionUser, competitionId: string, input: CompetitionInput) {
  await assertCompetitionAccess(actor, competitionId)
  // Older competitions may have no address yet; once one is saved it can't be blanked again.
  const prev = await queryOne<{ has_address: boolean }>(
    `select (address_line is not null) as has_address from competitions where id = $1`,
    [competitionId]
  )
  const c = cleanCompetition(input, !!prev?.has_address)
  const viewer = await loadViewer(actor)
  const payment = viewer.isAdmin && input.payment_mode !== undefined ? cleanPayment(input) : null
  if (payment) {
    const cur = await queryOne<{ payment_mode: string; teams: number }>(
      `select payment_mode, (select count(*)::int from teams where competition_id = $1) as teams from competitions where id = $1`,
      [competitionId]
    )
    if (cur && cur.payment_mode !== payment.payment_mode && cur.teams > 0) {
      throw new UserError("Teams have already registered, so the payment type can’t change. Amounts and the description can still be edited.")
    }
  }
  if (c.max_teams !== null) {
    const { n } = (await queryOne<{ n: number }>(`select count(*)::int n from teams where competition_id = $1`, [competitionId]))!
    if (c.max_teams < n) throw new UserError(`${n} teams are already registered, so the limit can’t be lower than ${n}.`)
  }
  await withTransaction(async (db) => {
  await saveDays(db, competitionId, c.days)
  await db.query(
    `update competitions set title = $2, description = $3, status = $4, format = $5, max_teams = $6,
            registration_opens = $7, registration_closes = $8, start_at = $9, end_at = $10, min_age = $11, max_age = $12,
            location_type = $13, venue_name = $14, address_line = $15, city = $16, postal_code = $17, location_notes = $18,
            rules_text = $19, rules_url = $20
      where id = $1`,
    [competitionId, c.title, c.description, c.status, c.format, c.max_teams, c.registration_opens, c.registration_closes, c.start_at, c.end_at, c.min_age, c.max_age,
     c.location_type, c.venue_name, c.address_line, c.city, c.postal_code, c.location_notes, c.rules_text, c.rules_url]
  )
  })
  if (payment) await savePayment(competitionId, payment)
  await audit(actor, "competition.update", competitionId, c.title)
  revalidatePublic()
  revalidatePath(`/competitions/${competitionId}`)
}

export async function deleteCompetition(actor: SessionUser, competitionId: string) {
  const comp = await assertCompetitionAccess(actor, competitionId, true)
  const { n } = (await queryOne<{ n: number }>(`select count(*)::int n from teams where competition_id = $1`, [competitionId]))!
  if (n > 0) throw new UserError("This competition has registered teams. Remove them first, or set it to complete instead.")
  await query(`delete from competitions where id = $1`, [competitionId])
  await audit(actor, "competition.delete", competitionId, comp.title)
  revalidatePublic()
}

// Withdraw a team (and its roster and invites) from a competition.
export async function removeTeam(actor: SessionUser, teamId: string) {
  if (!isUuid(teamId)) throw new UserError("Team not found.")
  const team = await queryOne<{ id: string; name: string; competition_id: string }>(
    `select id, name, competition_id from teams where id = $1`,
    [teamId]
  )
  if (!team) throw new UserError("Team not found.")
  await assertCompetitionAccess(actor, team.competition_id)
  const { auditNote, after } = await withTransaction(async (db) => {
    const res = await onTeamRemoved(db, teamId, actor)
    await db.query(`delete from teams where id = $1`, [teamId])
    return res
  })
  await audit(actor, "team.remove", team.competition_id, team.name + auditNote)
  for (const job of after) await job().catch((err) => console.error("After team removal", err))
  revalidatePublic()
  revalidatePath(`/competitions/${team.competition_id}`)
}

// Approve or deny a player's request to play under the competition's minimum age.
export async function decideAgeException(actor: SessionUser, memberId: string, decision: "approved" | "denied") {
  if (!isUuid(memberId)) throw new UserError("Player not found.")
  if (decision !== "approved" && decision !== "denied") throw new UserError("Choose approve or deny.")
  const m = await queryOne<{ full_name: string; age_exception: string | null; competition_id: string; team_name: string }>(
    `select tm.full_name, tm.age_exception, t.competition_id, t.name as team_name
       from team_members tm join teams t on t.id = tm.team_id where tm.id = $1`,
    [memberId]
  )
  if (!m || !m.age_exception) throw new UserError("That player has no age exception request.")
  await assertCompetitionAccess(actor, m.competition_id)
  await query(
    `update team_members set age_exception = $2, age_exception_decided_by = $3, age_exception_decided_at = now() where id = $1`,
    [memberId, decision, actor.id]
  )
  await audit(actor, `age_exception.${decision === "approved" ? "approve" : "deny"}`, m.competition_id, `${m.full_name} (${m.team_name})`)
  revalidatePath(`/organizer/competitions/${m.competition_id}`)
  revalidatePath("/team")
}

// ---------- reads for the portals ----------

export type RosterRow = {
  team_id: string
  team_name: string
  logo_url: string | null
  member_id: string
  full_name: string
  role: string
  member_email: string | null
  phone: string | null
  date_of_birth: string | null
  age: number | null
  joined: boolean
  invite_status: string | null
  age_exception: "requested" | "approved" | "denied" | null
  age_exception_note: string | null
  guardian_email: boolean
}

// Full roster with contact details. Callers must have passed assertCompetitionAccess first.
export async function competitionRoster(competitionId: string): Promise<RosterRow[]> {
  return query<RosterRow>(
    `select t.id as team_id, t.name as team_name, t.logo_url,
            tm.id as member_id, tm.full_name, tm.role, tm.member_email, tm.phone,
            to_char(tm.date_of_birth, 'YYYY-MM-DD') as date_of_birth,
            case when tm.date_of_birth is not null
                 then extract(year from age(current_date, tm.date_of_birth))::int end as age,
            (tm.user_id is not null) as joined, tm.age_exception, tm.age_exception_note, coalesce(tm.guardian_email, false) as guardian_email,
            (select i.status from team_invitations i where i.team_member_id = tm.id
              order by i.created_at desc limit 1) as invite_status
       from teams t
       left join team_members tm on tm.team_id = t.id
      where t.competition_id = $1
      order by t.name, (tm.role = 'captain') desc, tm.full_name`,
    [competitionId]
  )
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v)
  // Stop spreadsheet apps from treating user-entered text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function competitionRosterCsv(actor: SessionUser, competitionId: string): Promise<{ csv: string; title: string }> {
  const comp = await assertCompetitionAccess(actor, competitionId)
  const rows = await competitionRoster(competitionId)
  const header = ["Team", "Name", "Role", "Email", "Email belongs to", "Phone", "Date of birth", "Age", "Account", "Invite", "Age exception", "Exception reason"]
  const lines = [header, ...rows.filter((r) => r.member_id).map((r) => [
    r.team_name,
    r.full_name,
    r.role,
    r.member_email,
    r.member_email ? (r.guardian_email ? "parent/guardian" : "player") : "",
    r.phone,
    r.date_of_birth,
    r.age,
    r.joined ? "joined" : "not yet",
    r.invite_status ?? "",
    r.age_exception ?? "",
    r.age_exception_note ?? "",
  ])]
  await audit(actor, "roster.export", competitionId, comp.title)
  return { csv: lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n", title: comp.title }
}
