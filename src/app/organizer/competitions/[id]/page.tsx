import { Fragment } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { query, queryOne } from "@/lib/db"
import { UUID_RE, requireOrganizerPage, roleIn } from '@/lib/authz'
import { competitionRoster, type RosterRow } from '@/lib/portal-service'
import { Button } from '@/components/ui/button'
import { TeamLogo } from '@/components/team-logo'
import { AgeExceptionButtons, CompetitionForm, DeleteCompetitionButton, RemoveTeamButton } from '../../organizer-controls'
import type { CompetitionLocation } from '@/lib/location'
import { formatMoney, type CompetitionPayment } from '@/lib/payment-rules'
import { MIN_PLAYERS_PRESENT } from '@/lib/attendance-rules'
import { formatDate } from '@/lib/tz'
import { REMIND_AFTER_HOURS, REMOVE_AFTER_REMINDER_HOURS } from '@/lib/unpaid-rules'

export const metadata: Metadata = { title: 'Manage competition' }
export const dynamic = 'force-dynamic'

const EXCEPTION_TONE = { requested: 'text-brand-yellow font-semibold', approved: 'text-emerald-400', denied: 'text-destructive' } as const

const inviteLabel = (r: RosterRow) =>
  r.joined ? 'Joined' : r.invite_status === 'pending' ? 'Invite sent' : r.invite_status ? `Invite ${r.invite_status}` : 'Not invited'

export default async function ManageCompetition({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const viewer = await requireOrganizerPage(`/organizer/competitions/${id}`)
  if (!UUID_RE.test(id)) notFound()
  const comp = await queryOne<{
    id: string; organization_id: string | null; org_name: string | null; title: string; description: string | null; status: string; format: string
    max_teams: number | null; min_age: number | null; max_age: number | null; registration_opens: Date | null; registration_closes: Date | null; start_at: Date | null; end_at: Date | null
    rules_text: string | null; rules_url: string | null
  } & CompetitionLocation & CompetitionPayment>(
    `select c.*, o.name as org_name from competitions c left join organizations o on o.id = c.organization_id where c.id = $1`,
    [id]
  )
  if (!comp) notFound()
  const role = comp.organization_id ? roleIn(viewer, comp.organization_id) : null
  if (!viewer.isAdmin && !role) notFound()
  const isOwner = viewer.isAdmin || role === 'owner'

  const days = await query<{ id: string; label: string; starts_at: Date; ends_at: Date; players: number; teams_in: number }>(
    `select d.id, d.label, d.starts_at, d.ends_at,
            (select count(*)::int from attendance a where a.day_id = d.id) as players,
            (select count(*)::int from (
               select tm.team_id from attendance a join team_members tm on tm.id = a.team_member_id
                where a.day_id = d.id group by tm.team_id
               having count(*) >= least(${MIN_PLAYERS_PRESENT}, (select count(*) from team_members x where x.team_id = tm.team_id))
             ) t) as teams_in
       from competition_days d where d.competition_id = $1 order by d.starts_at`,
    [id]
  )
  const roster = await competitionRoster(id)
  const teams = new Map<string, { name: string; logo_url: string | null; members: RosterRow[] }>()
  for (const r of roster) {
    const t = teams.get(r.team_id) ?? { name: r.team_name, logo_url: r.logo_url, members: [] }
    if (r.member_id) t.members.push(r)
    teams.set(r.team_id, t)
  }
  const payState = new Map(
    (await query<{ id: string; payment_status: string; held: boolean; paid_cents: number; removal_at: Date | null }>(
      `select t.id, t.payment_status, coalesce(t.hold_expires_at > now(), false) as held,
              t.unpaid_reminder_sent_at + make_interval(hours => ${REMOVE_AFTER_REMINDER_HOURS}) as removal_at,
              coalesce((select sum(amount_cents) from payments p where p.team_id = t.id and p.status = 'completed'), 0)::int as paid_cents
         from teams t where t.competition_id = $1`,
      [id]
    )).map((r) => [r.id, r])
  )
  // Teams still waiting to pay aren't on the check-in list, so they don't count towards attendance.
  const activeTeams = [...teams.keys()].filter((t) => payState.get(t)?.payment_status !== 'awaiting_payment').length
  const payLabel = (teamId: string) => {
    const p = payState.get(teamId)
    if (!p || comp.payment_mode === 'free') return null
    if (p.payment_status === 'paid') return { text: `Paid ${formatMoney(p.paid_cents)}`, tone: 'text-emerald-400' }
    if (p.payment_status === 'paid_over_capacity') return { text: `Paid ${formatMoney(p.paid_cents)}, over capacity (admin decision)`, tone: 'text-brand-yellow' }
    if (p.payment_status === 'awaiting_payment') {
      if (p.held) return { text: 'Awaiting payment (spot held)', tone: 'text-muted-foreground' }
      return {
        text: p.removal_at
          ? `Unpaid, not counted · reminder sent, removed after ${formatDate(p.removal_at, 'dateTime')}`
          : 'Unpaid, hold expired (not counted)',
        tone: 'text-muted-foreground',
      }
    }
    return null
  }
  const players = roster.filter((r) => r.member_id).length
  const archived = await query<{ id: string; team_name: string; captain_email: string | null; registered_at: Date | null; archived_at: Date; reason: string; roster: { full_name: string; role: string }[]; back: boolean }>(
    `select a.id, a.team_name, a.captain_email, a.registered_at, a.archived_at, a.reason, a.roster,
            exists (select 1 from teams t where t.competition_id = a.competition_id
                      and (t.captain_user_id = a.captain_user_id or lower(t.name) = lower(a.team_name))) as back
       from archived_teams a where a.competition_id = $1 order by a.archived_at desc`,
    [id]
  )
  // Same rule as registration's max_teams check: unpaid teams whose hold ran out don't count.
  const spotsHeld = [...teams.keys()].filter((t) => { const p = payState.get(t); return !p || p.payment_status !== 'awaiting_payment' || p.held }).length
  const pendingExceptions = roster.filter((r) => r.age_exception === 'requested').length

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">
            {comp.organization_id ? <Link href={`/organizer/orgs/${comp.organization_id}`} className="hover:underline">{comp.org_name}</Link> : 'No organization'}
          </p>
          <h1 className="mt-2 text-3xl font-bold">{comp.title}</h1>
        </div>
        <Button asChild variant="outline"><Link href={`/competitions/${comp.id}`}>View public page</Link></Button>
      </div>

      <section aria-labelledby="attendance-heading" className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="attendance-heading" className="font-display text-xl font-semibold">Attendance</h2>
          {days.length > 0 && (
            <Button asChild size="sm"><Link href={`/organizer/competitions/${comp.id}/attendance`}>Take attendance</Link></Button>
          )}
        </div>
        {days.length ? (
          <ul className="divide-y text-sm">
            {days.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/organizer/competitions/${comp.id}/attendance?day=${d.id}`} className="font-medium hover:underline">
                  {d.label} <span className="font-normal text-muted-foreground">· {formatDate(d.starts_at, 'dateTime')}</span>
                </Link>
                <span className="text-muted-foreground">{d.teams_in} of {activeTeams} teams checked in · {d.players} players</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Add event days in the settings below to take attendance.</p>
        )}
        <p className="text-xs text-muted-foreground">
          A team counts as checked in once at least {MIN_PLAYERS_PRESENT} of its players are. Captains have a check-in QR code on their team page; scanning it with your phone’s camera opens their team here.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Settings</h2>
        <CompetitionForm
          competitionId={comp.id}
          values={{
            title: comp.title,
            description: comp.description ?? '',
            status: comp.status,
            format: comp.format,
            max_teams: comp.max_teams,
            min_age: comp.min_age,
            max_age: comp.max_age,
            registration_opens: comp.registration_opens?.toISOString() ?? null,
            registration_closes: comp.registration_closes?.toISOString() ?? null,
            days: days.map((d) => ({ id: d.id, label: d.label, starts_at: d.starts_at.toISOString(), ends_at: d.ends_at.toISOString() })),
            location_type: comp.location_type,
            venue_name: comp.venue_name,
            address_line: comp.address_line,
            city: comp.city,
            postal_code: comp.postal_code,
            location_notes: comp.location_notes,
            rules_text: comp.rules_text,
            rules_url: comp.rules_url,
            payment_mode: comp.payment_mode,
            payment_min_cents: comp.payment_min_cents,
            payment_suggested_cents: comp.payment_suggested_cents,
            payment_purpose: comp.payment_purpose,
          }}
          canSetPayment={viewer.isAdmin}
        />
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">
            Teams <span className="text-muted-foreground">({spotsHeld}{comp.max_teams ? ` of ${comp.max_teams}` : ''} · {players} players)</span>
          </h2>
          <Button asChild variant="outline" size="sm">
            <a href={`/organizer/competitions/${comp.id}/export`} download>Export roster (CSV)</a>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Rosters include phone numbers and dates of birth. Exports are recorded in the activity log.</p>
        {pendingExceptions > 0 && (
          <p role="status" className="rounded-lg border border-brand-yellow/40 bg-brand-yellow/10 p-3 text-sm">
            {pendingExceptions} age exception request{pendingExceptions > 1 ? 's' : ''} waiting for review. They’re marked on the rosters below.
          </p>
        )}
        {[...teams.entries()].map(([teamId, t]) => (
          <div key={teamId} className="rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <TeamLogo url={t.logo_url} name={t.name} />
                <h3 className="truncate font-display text-lg font-semibold">{t.name}</h3>
                {payLabel(teamId) && <span className={`text-sm ${payLabel(teamId)!.tone}`}>{payLabel(teamId)!.text}</span>}
              </div>
              <RemoveTeamButton
                teamId={teamId}
                name={t.name}
                paidCents={payState.get(teamId)?.paid_cents ?? 0}
                paymentMode={comp.payment_mode}
                overCapacity={payState.get(teamId)?.payment_status === 'paid_over_capacity'}
              />
            </div>
            <div tabIndex={0} role="region" aria-label={`${t.name} roster`} className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr><th scope="col" className="py-1 pr-3">Name</th><th scope="col" className="py-1 pr-3">Role</th><th scope="col" className="py-1 pr-3">Email</th><th scope="col" className="py-1 pr-3">Phone</th><th scope="col" className="py-1 pr-3">Age</th><th scope="col" className="py-1">Status</th></tr>
                </thead>
                <tbody className="divide-y">
                  {t.members.map((m) => (
                    <Fragment key={m.member_id}>
                    <tr>
                      <td className="py-1.5 pr-3 font-medium">{m.full_name}</td>
                      <td className="py-1.5 pr-3 capitalize">{m.role}</td>
                      <td className="py-1.5 pr-3 text-muted-foreground">{m.member_email ? (m.guardian_email ? `${m.member_email} (parent)` : m.member_email) : '—'}</td>
                      <td className="py-1.5 pr-3 text-muted-foreground">{m.phone ?? '—'}</td>
                      <td className="py-1.5 pr-3">{m.age ?? '—'}</td>
                      <td className="py-1.5">{inviteLabel(m)}</td>
                    </tr>
                    {m.age_exception && (
                      <tr className="border-t-0">
                        <td colSpan={6} className="pb-2 pt-0">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-background/60 px-3 py-2 text-xs">
                            <span className={EXCEPTION_TONE[m.age_exception]}>Age exception {m.age_exception}</span>
                            {m.age_exception_note && <span className="text-muted-foreground">“{m.age_exception_note}”</span>}
                            <div className="ml-auto"><AgeExceptionButtons memberId={m.member_id} name={m.full_name} status={m.age_exception} /></div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        {!teams.size && <p className="text-muted-foreground">No teams have registered yet.</p>}
      </section>

      {archived.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold">
            Removed for non-payment <span className="text-muted-foreground">({archived.length})</span>
          </h2>
          <p className="text-sm text-muted-foreground">
            Unpaid teams get a reminder {REMIND_AFTER_HOURS} hours after registering and are removed {REMOVE_AFTER_REMINDER_HOURS} hours
            later, which frees their name and players. Nobody on these teams was charged.
          </p>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-muted-foreground">
                <tr><th className="p-3">Team</th><th className="p-3">Captain</th><th className="p-3">Players</th><th className="p-3">Registered</th><th className="p-3">Removed</th></tr>
              </thead>
              <tbody>
                {archived.map((a) => (
                  <tr key={a.id} className="border-t align-top">
                    <td className="p-3 font-medium">
                      {a.team_name}
                      {a.back && <span className="ml-2 text-xs font-semibold text-brand-yellow">Registered again</span>}
                    </td>
                    <td className="p-3">{a.captain_email ?? '—'}</td>
                    <td className="p-3 text-muted-foreground">{a.roster.map((m) => m.full_name).join(', ') || '—'}</td>
                    <td className="p-3 whitespace-nowrap">{a.registered_at ? formatDate(a.registered_at, 'date') : '—'}</td>
                    <td className="p-3 whitespace-nowrap">
                      {formatDate(a.archived_at, 'date')}
                      <span className="block text-xs text-muted-foreground">{a.reason === 'unpaid_replaced' ? 'Name or captain reused' : 'After reminder'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {isOwner && (
        <section className="space-y-3 rounded-xl border border-destructive/30 p-5">
          <h2 className="font-display text-lg font-semibold">Danger zone</h2>
          <p className="text-sm text-muted-foreground">A competition can only be deleted once it has no teams. Otherwise set its status to complete.</p>
          <DeleteCompetitionButton competitionId={comp.id} orgId={comp.organization_id} />
        </section>
      )}
    </div>
  )
}
