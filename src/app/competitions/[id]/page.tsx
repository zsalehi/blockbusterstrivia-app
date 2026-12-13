import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatDate } from '@/lib/tz'
import { getSessionUser } from '@/lib/session'
import { query, queryOne } from '@/lib/db'
import { isRegistrationOpen } from '@/lib/competition'
import { PageHeader } from '@/components/page-header'
import { TeamLogo } from '@/components/team-logo'
import { Button } from '@/components/ui/button'
import { formatAddress, mapsUrl, type CompetitionLocation } from '@/lib/location'
import { formatMoney, isPaid, paymentModeLabel, type CompetitionPayment } from '@/lib/payment-rules'

export const metadata: Metadata = { title: 'Competition' }
export const dynamic = 'force-dynamic'

type Competition = {
  id: string
  title: string
  description: string | null
  registration_opens: Date | null
  registration_closes: Date | null
  start_at: Date | null
  end_at: Date | null
  rules_text: string | null
  rules_url: string | null
} & CompetitionLocation & CompetitionPayment

export default async function CompetitionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const comp = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ? await queryOne<Competition>(
        `select id, title, description, registration_opens, registration_closes, start_at, end_at,
                location_type, venue_name, address_line, city, postal_code, location_notes,
                rules_text, rules_url,
                payment_mode, payment_min_cents, payment_suggested_cents, payment_purpose
           from competitions where id = $1`,
        [id]
      )
    : null
  if (!comp) notFound()

  const user = await getSessionUser()
  const teams = await query<{ id: string; name: string; logo_url: string | null }>(
    `select id, name, logo_url from teams where competition_id = $1 order by name`,
    [comp.id]
  )
  const myTeam = user
    ? await queryOne<{ team_id: string }>(
        `select team_id from v_my_teams where user_id = $1 and competition_id = $2`,
        [user.id, comp.id]
      )
    : null
  const days = await query<{ id: string; label: string; starts_at: Date; ends_at: Date }>(
    `select id, label, starts_at, ends_at from competition_days where competition_id = $1 order by starts_at`,
    [comp.id]
  )
  const open = isRegistrationOpen(comp)
  const address = formatAddress(comp)
  const maps = mapsUrl(comp)
  const hasLocation = comp.location_type === 'online' || comp.venue_name || address

  return (
    <>
      <PageHeader
        eyebrow={comp.start_at ? `Starts ${formatDate(comp.start_at, 'longDate')}` : 'Competition'}
        title={comp.title}
        lead={comp.description ?? undefined}
      />
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-10">
        <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-5">
          <p className="flex-1 text-muted-foreground">
            {myTeam
              ? 'Your team is registered for this competition.'
              : open
                ? 'Registration is open.'
                : 'Registration is closed.'}
          </p>
          {myTeam ? (
            <Button asChild>
              <Link href={`/team?id=${myTeam.team_id}`}>Manage your team</Link>
            </Button>
          ) : open ? (
            <Button asChild>
              <Link href={`/register-team?competition_id=${comp.id}`}>Register your team</Link>
            </Button>
          ) : null}
        </div>

        {isPaid(comp) && comp.payment_min_cents && (
          <section aria-labelledby="entry-heading" className="rounded-xl border bg-card p-5">
            <h2 id="entry-heading" className="mb-2 font-display text-xl font-semibold">{paymentModeLabel(comp.payment_mode)}</h2>
            <p>
              Each team pays at least <b>{formatMoney(comp.payment_min_cents)}</b> when registering
              {comp.payment_mode === 'donation' ? ', and can give more if they like.' : '.'}
            </p>
            {comp.payment_purpose && <p className="mt-2 text-sm text-muted-foreground">{comp.payment_purpose}</p>}
          </section>
        )}

        {days.length > 0 && (
          <section aria-labelledby="dates-heading" className="rounded-xl border bg-card p-5">
            <h2 id="dates-heading" className="mb-3 font-display text-xl font-semibold">{days.length > 1 ? 'Dates' : 'Date'}</h2>
            <ul className="divide-y">
              {days.map((d) => (
                <li key={d.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
                  <span className="font-medium">{d.label}</span>
                  <span className="text-muted-foreground">
                    {formatDate(d.starts_at, 'weekdayDate')} · {formatDate(d.starts_at, 'time')}–{formatDate(d.ends_at, 'time')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {hasLocation && (
          <section aria-labelledby="location-heading" className="rounded-xl border bg-card p-5">
            <h2 id="location-heading" className="mb-2 font-display text-xl font-semibold">Location</h2>
            {comp.location_type === 'online' ? (
              <p className="font-medium">Online</p>
            ) : (
              <address className="not-italic">
                {comp.venue_name && <p className="font-medium">{comp.venue_name}</p>}
                {address && <p className="text-muted-foreground">{address}</p>}
              </address>
            )}
            {comp.location_notes && <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{comp.location_notes}</p>}
            {maps && (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <a href={maps} target="_blank" rel="noopener noreferrer">Open in Maps</a>
              </Button>
            )}
          </section>
        )}

        {(comp.rules_text || comp.rules_url) && (
          <section aria-labelledby="rules-heading" id="format" className="scroll-mt-24 rounded-xl border bg-card p-5">
            <h2 id="rules-heading" className="mb-2 font-display text-xl font-semibold">Format &amp; rules</h2>
            {comp.rules_text && <p className="whitespace-pre-line text-muted-foreground">{comp.rules_text}</p>}
            {comp.rules_url && (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <a href={comp.rules_url} target="_blank" rel="noopener noreferrer">Read the full rules</a>
              </Button>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              New to BlockBusters? <Link href="/how-to-play" className="underline hover:text-foreground">Learn how to play</Link>.
            </p>
          </section>
        )}

        <section>
          <h2 className="mb-3 font-display text-xl font-semibold">
            Teams <span className="text-muted-foreground">({teams.length})</span>
          </h2>
          {teams.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {teams.map((t) => (
                <li key={t.id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                  <TeamLogo url={t.logo_url} name={t.name} />
                  <span className="truncate font-medium">{t.name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No teams yet.</p>
          )}
        </section>
      </div>
    </>
  )
}
