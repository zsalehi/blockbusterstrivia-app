import "server-only"
import { query, queryOne } from "./db"
import { UUID_RE, assertCompetitionAccess } from "./authz"
import { UserError } from "./team-service"
import type { SessionUser } from "./session"

export type AttendanceDay = { id: string; label: string; starts_at: Date; ends_at: Date }
export type AttendancePlayer = { id: string; full_name: string; role: string; present: boolean }
export type AttendanceTeam = { id: string; name: string; logo_url: string | null; players: AttendancePlayer[] }

// Teams still waiting to pay hold no real spot, so they're left off the check-in list.
const ACTIVE_TEAM = `t.payment_status in ('not_required', 'paid', 'paid_over_capacity')`

export async function competitionDays(competitionId: string): Promise<AttendanceDay[]> {
  return query<AttendanceDay>(
    `select id, label, starts_at, ends_at from competition_days where competition_id = $1 order by starts_at`,
    [competitionId]
  )
}

// Which day to open by default: today's (Toronto), else the next one coming up, else the last one.
export function defaultDay(days: AttendanceDay[], now = new Date()): AttendanceDay | null {
  if (!days.length) return null
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" })
  const key = today.format(now)
  return (
    days.find((d) => today.format(d.starts_at) === key) ??
    days.find((d) => d.starts_at > now) ??
    days.at(-1)!
  )
}

export async function attendanceList(competitionId: string, dayId: string): Promise<AttendanceTeam[]> {
  const rows = await query<{ team_id: string; team_name: string; logo_url: string | null; member_id: string; full_name: string; role: string; present: boolean }>(
    `select t.id as team_id, t.name as team_name, t.logo_url, m.id as member_id, m.full_name, m.role,
            exists (select 1 from attendance a where a.day_id = $2 and a.team_member_id = m.id) as present
       from teams t join team_members m on m.team_id = t.id
      where t.competition_id = $1 and ${ACTIVE_TEAM}
      order by lower(t.name), m.role = 'captain' desc, lower(m.full_name)`,
    [competitionId, dayId]
  )
  const teams = new Map<string, AttendanceTeam>()
  for (const r of rows) {
    const t = teams.get(r.team_id) ?? { id: r.team_id, name: r.team_name, logo_url: r.logo_url, players: [] }
    t.players.push({ id: r.member_id, full_name: r.full_name, role: r.role, present: r.present })
    teams.set(r.team_id, t)
  }
  return [...teams.values()]
}

// Checks the organizer may run this day, and returns its competition.
async function assertDayAccess(actor: SessionUser, dayId: string) {
  const day = UUID_RE.test(dayId)
    ? await queryOne<{ competition_id: string }>(`select competition_id from competition_days where id = $1`, [dayId])
    : null
  if (!day) throw new UserError("That event day no longer exists. Reload the page.")
  await assertCompetitionAccess(actor, day.competition_id)
  return day.competition_id
}

// Marks players present or not present. Every player must be on an active team in the day's competition.
export async function setAttendance(actor: SessionUser, dayId: string, memberIds: string[], present: boolean) {
  const competitionId = await assertDayAccess(actor, dayId)
  const ids = [...new Set(memberIds)].filter((id) => UUID_RE.test(id))
  if (!ids.length || ids.length > 20) throw new UserError("Choose who to check in.")
  const { n } = (await queryOne<{ n: number }>(
    `select count(*)::int n from team_members m join teams t on t.id = m.team_id
      where m.id = any($1::uuid[]) and t.competition_id = $2 and ${ACTIVE_TEAM}`,
    [ids, competitionId]
  ))!
  if (n !== ids.length) throw new UserError("A player on this list has changed. Reload the page.")
  if (present) {
    await query(
      `insert into attendance (day_id, team_member_id, marked_by)
       select $1, unnest($2::uuid[]), $3 on conflict do nothing`,
      [dayId, ids, actor.id]
    )
  } else {
    await query(`delete from attendance where day_id = $1 and team_member_id = any($2::uuid[])`, [dayId, ids])
  }
}
