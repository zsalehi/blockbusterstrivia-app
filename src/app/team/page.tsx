import type { Metadata } from 'next'
import { ADMIN_CONTACT_EMAIL } from '@/lib/contact'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import { query, queryOne } from '@/lib/db'
import { MAX_TEAM_SIZE } from '@/lib/team-service'
import { PageHeader } from '@/components/page-header'
import { TeamLogo } from '@/components/team-logo'
import { Button } from '@/components/ui/button'
import { AddMembersForm, InviteActions, LogoForm, RemoveMemberButton } from './team-controls'
import { ageRuleFor, ageRuleText } from '@/lib/validation'
import { EMPTY_RECEIPT, formatMoney, paymentModeLabel, paymentOptions, type CompetitionPayment, type ReceiptDetails } from '@/lib/payment-rules'
import { formatDate } from '@/lib/tz'
import { PaymentPanel, PaymentProcessing } from './payment-panel'
import { checkInQrDataUrl } from '@/lib/check-in-qr'
import { MIN_PLAYERS_PRESENT } from '@/lib/attendance-rules'

export const metadata: Metadata = { title: 'Manage team' }
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Member = {
  id: string
  user_id: string | null
  role: string
  full_name: string
  handle: string | null
  phone: string | null
  member_email: string | null
  age: number | null
  invitation_id: string | null
  invitation_status: string | null
  invitation_expired: boolean | null
  age_exception: 'requested' | 'approved' | 'denied' | null
  guardian_email: boolean
}

const EXCEPTION_LABEL = {
  requested: { text: 'Age exception requested, waiting for an organizer', tone: 'text-brand-yellow' },
  approved: { text: 'Age exception approved', tone: 'text-emerald-400' },
  denied: { text: 'Age exception not approved. Replace this player or contact the organizers.', tone: 'text-destructive' },
} as const

function slotStatus(m: Member, awaitingPayment = false): { label: string; tone: string } {
  if (m.user_id) return { label: 'Joined', tone: 'text-emerald-400' }
  if (m.guardian_email) return { label: 'Parent-managed', tone: 'text-emerald-400' }
  if (m.invitation_status === 'pending' && !m.invitation_expired) return { label: 'Invite sent', tone: 'text-brand-yellow' }
  if (m.invitation_status === 'pending' || m.invitation_status === 'expired') return { label: 'Invite expired', tone: 'text-muted-foreground' }
  if (m.invitation_status === 'revoked') return { label: 'Invite cancelled', tone: 'text-muted-foreground' }
  if (awaitingPayment && m.member_email) return { label: 'Invited after payment', tone: 'text-muted-foreground' }
  return { label: m.member_email ? 'Not invited' : 'No email', tone: 'text-muted-foreground' }
}

export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; registered?: string; paid?: string }>
}) {
  const { id = '', registered, paid } = await searchParams
  const here = `/team?id=${encodeURIComponent(id)}`

  const user = await getSessionUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(here)}`)

  const team = UUID.test(id)
    ? await queryOne<{ id: string; name: string; logo_url: string | null; captain_user_id: string | null; competition_id: string; competition_title: string; min_age: number | null; max_age: number | null; start_at: Date | null; payment_status: string; hold_expires_at: Date | null; hold_active: boolean; paid_cents: number; roster_locked: boolean } & CompetitionPayment>(
        `select t.id, t.name, t.logo_url, t.captain_user_id, t.competition_id, c.title as competition_title, c.min_age, c.max_age, c.start_at,
                t.payment_status, t.hold_expires_at, coalesce(t.hold_expires_at > now(), false) as hold_active, coalesce(c.registration_closes <= now(), false) as roster_locked, c.payment_mode, c.payment_min_cents, c.payment_suggested_cents, c.payment_purpose,
                coalesce((select sum(amount_cents) from payments p where p.team_id = t.id and p.status = 'completed'), 0)::int as paid_cents
           from teams t join competitions c on c.id = t.competition_id where t.id = $1`,
        [id]
      )
    : null

  const isMember = team
    ? !!(await queryOne(`select 1 from team_members where team_id = $1 and user_id = $2`, [team.id, user.id]))
    : false

  // A team removed for non-payment: tell its captain what happened instead of "not found".
  const archived = !team && UUID.test(id)
    ? await queryOne<{ team_name: string; competition_id: string; competition_title: string; archived_at: Date }>(
        `select a.team_name, a.competition_id, c.title as competition_title, a.archived_at
           from archived_teams a join competitions c on c.id = a.competition_id
          where a.id = $1 and a.captain_user_id = $2`,
        [id, user.id]
      )
    : null
  if (archived) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="text-3xl font-bold">Team removed</h1>
        <p className="mt-3 text-muted-foreground">
          “{archived.team_name}” was removed from {archived.competition_title} on {formatDate(archived.archived_at, 'date')} because
          the payment wasn’t completed. Nobody was charged. You can register again while registration is open and spots remain.
        </p>
        <Button className="mt-6" asChild>
          <Link href={`/competitions/${archived.competition_id}`}>View the competition</Link>
        </Button>
      </div>
    )
  }

  if (!team || !isMember) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="text-3xl font-bold">Team not found</h1>
        <p className="mt-3 text-muted-foreground">This team doesn’t exist, or you’re not on it.</p>
        <Button className="mt-6" asChild>
          <Link href="/teams">My teams</Link>
        </Button>
      </div>
    )
  }

  const isCaptain = team.captain_user_id === user.id
  const awaitingPayment = team.payment_status === 'awaiting_payment'
  // Pre-fill the tax receipt form with what this captain entered last time, so returning donors don't retype it.
  const receiptDefaults: ReceiptDetails = awaitingPayment && isCaptain && team.payment_mode === 'donation'
    ? (await queryOne<ReceiptDetails>(
        `select receipt_name as name, receipt_email as email, receipt_address as address, receipt_city as city,
                receipt_province as province, receipt_postal_code as "postalCode"
           from payments where captain_user_id = $1 and receipt_requested order by created_at desc limit 1`,
        [user.id]
      )) ?? { ...EMPTY_RECEIPT, email: user.email }
    : EMPTY_RECEIPT
  const holdActive = team.hold_active
  const ageRule = ageRuleFor(team)

  const members = await query<Member>(
    `select tm.id, tm.user_id, tm.role, tm.full_name, tm.handle, tm.phone, tm.member_email, tm.age_exception, tm.guardian_email,
            case when tm.date_of_birth is not null
                 then extract(year from age(current_date, tm.date_of_birth))::int end as age,
            i.id as invitation_id, i.status as invitation_status, (i.expires_at < now()) as invitation_expired
       from team_members tm
       left join lateral (
         select id, status, expires_at from team_invitations
          where team_member_id = tm.id order by created_at desc limit 1
       ) i on true
      where tm.team_id = $1
      order by (tm.role = 'captain') desc, tm.created_at`,
    [team.id]
  )

  // Check-in QR: only once the team holds a real spot and the competition has event days.
  const days = await query<{ label: string; starts_at: Date }>(
    `select label, starts_at from competition_days where competition_id = $1 and ends_at > now() order by starts_at`,
    [team.competition_id]
  )
  const showCheckIn = !awaitingPayment && days.length > 0
  const qr = showCheckIn ? await checkInQrDataUrl(team.competition_id, team.id) : null

  return (
    <>
      <PageHeader eyebrow={team.competition_title} title={team.name} />
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-10">
        {registered && !awaitingPayment && team.payment_status !== 'paid' && (
          <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            Your team is registered. Invites have been emailed to your teammates, and they’ll appear as “Joined” once they accept.
          </p>
        )}
        {registered && awaitingPayment && !paid && (
          <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            Your team is saved. Complete the payment below to finish registering. We’ve also emailed you a link to come back to this page.
          </p>
        )}
        {awaitingPayment && paid && <PaymentProcessing />}
        {awaitingPayment && isCaptain && team.payment_min_cents && (
          <PaymentPanel
            teamId={team.id}
            mode={team.payment_mode}
            minCents={team.payment_min_cents}
            options={paymentOptions(team)}
            purpose={team.payment_purpose ?? ''}
            holdText={holdActive ? formatDate(team.hold_expires_at!, 'dateTime') : null}
            receiptDefaults={receiptDefaults}
          />
        )}
        {team.payment_status === 'paid' && (
          <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            {paid || registered ? 'Payment received. You’re registered, and your teammates’ invites are on their way. ' : ''}
            Paid {formatMoney(team.paid_cents)} ({paymentModeLabel(team.payment_mode).toLowerCase()}).
            {isCaptain && (
              <>
                {' '}To withdraw your team, contact the organizer or email{' '}
                <a href={`mailto:${ADMIN_CONTACT_EMAIL}`} className="text-primary hover:underline">{ADMIN_CONTACT_EMAIL}</a>.
              </>
            )}
          </p>
        )}
        {team.payment_status === 'paid_over_capacity' && (
          <p className="rounded-lg border border-brand-yellow/40 bg-brand-yellow/10 p-4 text-sm">
            We received your payment of {formatMoney(team.paid_cents)}, but the competition filled up after your hold ran out. An organizer will be in touch to either confirm your spot or arrange a refund. Questions? Email{' '}
            <a href={`mailto:${ADMIN_CONTACT_EMAIL}`} className="text-primary hover:underline">{ADMIN_CONTACT_EMAIL}</a>.
          </p>
        )}

        {qr && (
          <section aria-labelledby="checkin-heading" className="flex flex-col items-center gap-5 rounded-xl border bg-card p-5 sm:flex-row sm:items-start">
            {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL, nothing to optimize */}
            <img src={qr} alt={`Check-in QR code for ${team.name}`} width={176} height={176} className="size-44 shrink-0 rounded-lg bg-white p-1" />
            <div className="space-y-2 text-sm">
              <h2 id="checkin-heading" className="font-display text-xl font-semibold">Event-day check-in</h2>
              <p className="text-muted-foreground">
                Show this code at the check-in desk on each event day. Organizers scan it to check your team in. At least {MIN_PLAYERS_PRESENT} players need to be checked in for your team to count as present.
              </p>
              <ul className="text-muted-foreground">
                {days.map((d) => (
                  <li key={d.starts_at.toISOString()}><span className="text-foreground">{d.label}</span> · {formatDate(d.starts_at, 'dateTime')}</li>
                ))}
              </ul>
            </div>
          </section>
        )}

        <section className="rounded-xl border bg-card p-5">
          <div className="mb-4 flex items-center gap-4">
            <TeamLogo url={team.logo_url} name={team.name} className="size-14" />
            <h2 className="font-display text-xl font-semibold">Roster</h2>
            <span className="ml-auto text-sm text-muted-foreground">{members.length} / {MAX_TEAM_SIZE}</span>
          </div>

          <ul className="divide-y divide-border">
            {members.map((m) => {
              const status = slotStatus(m, awaitingPayment)
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {m.full_name}
                      {m.role === 'captain' && <span className="ml-2 text-xs uppercase tracking-wide text-brand-yellow">Captain</span>}
                    </p>
                    {m.age_exception && (
                      <p className={`text-xs ${EXCEPTION_LABEL[m.age_exception].tone}`}>{EXCEPTION_LABEL[m.age_exception].text}</p>
                    )}
                    {isCaptain && (
                      <p className="truncate text-sm text-muted-foreground">
                        {[m.member_email && m.guardian_email ? `${m.member_email} (parent)` : m.member_email, m.phone, m.age !== null ? `Age ${m.age}` : null].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <span className={`text-sm ${status.tone}`}>{status.label}</span>
                  {isCaptain && m.role !== 'captain' && (
                    <div className="flex items-center gap-1">
                      {m.invitation_id && !m.user_id && (
                        <InviteActions invitationId={m.invitation_id} status={m.invitation_status!} />
                      )}
                      {!team.roster_locked && <RemoveMemberButton memberId={m.id} name={m.full_name} />}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {isCaptain && team.roster_locked && (
            <p className="mt-4 text-sm text-muted-foreground">
              Registration has closed, so the roster is locked. Contact the organizer or email{' '}
              <a href={`mailto:${ADMIN_CONTACT_EMAIL}`} className="text-primary hover:underline">{ADMIN_CONTACT_EMAIL}</a> if something&rsquo;s wrong.
            </p>
          )}
        </section>

        {isCaptain && !awaitingPayment && !team.roster_locked && members.length < MAX_TEAM_SIZE && (
          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-4 font-display text-xl font-semibold">Add teammates</h2>
            {ageRuleText(ageRule) && <p className="-mt-2 mb-4 text-sm text-muted-foreground">{ageRuleText(ageRule)}</p>}
            <AddMembersForm teamId={team.id} slotsLeft={MAX_TEAM_SIZE - members.length} ageRule={ageRule} />
          </section>
        )}

        {isCaptain && (
          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-4 font-display text-xl font-semibold">Team logo</h2>
            <LogoForm teamId={team.id} initialUrl={team.logo_url ?? ''} />
          </section>
        )}
      </div>
    </>
  )
}
