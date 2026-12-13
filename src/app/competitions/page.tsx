import type { Metadata } from 'next'
import Link from 'next/link'
import { query } from '@/lib/db'
import { formatDate } from '@/lib/tz'
import { PageHeader } from '@/components/page-header'
import { locationLabel, type CompetitionLocation } from '@/lib/location'
import { formatMoney, paymentModeLabel, type PaymentMode } from '@/lib/payment-rules'
import { cn } from '@/lib/utils'

export const metadata: Metadata = {
  title: 'Competitions',
  description: 'BlockBusters Trivia competitions, grouped by the organization running each one.',
}
export const dynamic = 'force-dynamic'

type Registration = 'open' | 'soon' | 'closed'

type Row = {
  id: string
  title: string
  description: string | null
  start_at: Date | null
  end_at: Date | null
  registration_opens: Date | null
  registration: Registration
  is_past: boolean
  payment_mode: PaymentMode
  payment_min_cents: number | null
  org_id: string | null
  org_name: string | null
  org_description: string | null
} & CompetitionLocation

type OrgGroup = { id: string; name: string; description: string | null; competitions: Row[] }

// Time-based states are worked out in SQL so "now" is the database's clock, in one place.
const SQL = `
  select c.id, c.title, c.description, c.start_at, c.end_at, c.registration_opens,
         c.location_type, c.venue_name, c.address_line, c.city, c.postal_code, c.location_notes,
         c.payment_mode, c.payment_min_cents,
         case
           when c.registration_opens is null or c.registration_closes is null then 'open'
           when now() < c.registration_opens then 'soon'
           when now() <= c.registration_closes then 'open'
           else 'closed'
         end as registration,
         (c.status = 'complete' or coalesce(c.end_at, c.start_at + interval '1 day') < now()) as is_past,
         o.id as org_id, o.name as org_name, o.description as org_description
    from competitions c
    left join organizations o on o.id = c.organization_id
   order by c.start_at nulls last, c.title`

const REG_LABEL: Record<Registration, { text: string; tone: string }> = {
  open: { text: 'Registration open', tone: 'bg-emerald-500/15 text-emerald-400' },
  soon: { text: 'Opening soon', tone: 'bg-brand-yellow/15 text-brand-yellow' },
  closed: { text: 'Registration closed', tone: 'bg-muted text-muted-foreground' },
}

function groupByOrg(rows: Row[]): OrgGroup[] {
  const groups = new Map<string, OrgGroup>()
  for (const r of rows) {
    const key = r.org_id ?? 'none'
    if (!groups.has(key)) groups.set(key, { id: key, name: r.org_name ?? 'Other competitions', description: r.org_description, competitions: [] })
    groups.get(key)!.competitions.push(r)
  }
  // Organizations with registration open come first, then by their next competition date.
  // Competitions with no organization always go last.
  const rank = (g: OrgGroup) => (g.id === 'none' ? 2 : g.competitions.some((c) => c.registration === 'open') ? 0 : 1)
  const next = (g: OrgGroup) => Math.min(...g.competitions.map((c) => c.start_at?.getTime() ?? Infinity))
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || next(a) - next(b) || a.name.localeCompare(b.name))
}

function CompetitionCard({ c }: { c: Row }) {
  const where = locationLabel(c)
  const reg = REG_LABEL[c.registration]
  const paid = c.payment_mode !== 'free' && c.payment_min_cents
  return (
    <li>
      <Link
        href={`/competitions/${c.id}`}
        className="group flex h-full flex-col rounded-xl border bg-card p-5 transition-colors hover:border-primary/60 focus-visible:border-primary focus-visible:outline-none"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', reg.tone)}>
            {c.registration === 'soon' && c.registration_opens ? `Opens ${formatDate(c.registration_opens)}` : reg.text}
          </span>
          {paid && (
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
              {paymentModeLabel(c.payment_mode)} from {formatMoney(c.payment_min_cents!)}
            </span>
          )}
        </div>
        <h3 className="mt-3 text-xl font-semibold group-hover:text-primary">{c.title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {[c.start_at ? formatDate(c.start_at, 'longDate') : 'Date to be announced', where].filter(Boolean).join(' · ')}
        </p>
        {c.description && <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{c.description}</p>}
        <span className="mt-auto pt-4 text-sm font-medium text-primary">View details &rarr;</span>
      </Link>
    </li>
  )
}

export default async function CompetitionsPage() {
  let rows: Row[]
  try {
    rows = await query<Row>(SQL)
  } catch (error) {
    console.error('Error fetching competitions:', error)
    return <p className="mt-10 text-center text-destructive">Failed to load competitions.</p>
  }

  const current = groupByOrg(rows.filter((r) => !r.is_past))
  const past = rows.filter((r) => r.is_past).sort((a, b) => (b.start_at?.getTime() ?? 0) - (a.start_at?.getTime() ?? 0))

  return (
    <>
      <PageHeader
        eyebrow="Competitions"
        title="Find a competition"
        lead="Competitions are run by different organizations in the community. Pick one to see its dates, location, format and how to register."
      />

      <div className="mx-auto max-w-6xl space-y-14 px-4 py-14 lg:py-16">
        {current.length ? (
          current.map((org) => (
            <section key={org.id} aria-labelledby={`org-${org.id}`}>
              <div className="border-b border-border pb-3">
                {org.id !== 'none' && <p className="eyebrow text-sm">Run by</p>}
                <h2 id={`org-${org.id}`} className="mt-1 font-brand text-2xl sm:text-3xl">{org.name}</h2>
                {org.description && <p className="mt-2 max-w-3xl text-muted-foreground">{org.description}</p>}
              </div>
              <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {org.competitions.map((c) => (
                  <CompetitionCard key={c.id} c={c} />
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground">
            No upcoming competitions right now. Check back soon.
          </p>
        )}

        {past.length > 0 && (
          <details className="group rounded-xl border bg-card">
            <summary className="cursor-pointer list-none p-5 font-display text-xl tracking-wide marker:hidden [&::-webkit-details-marker]:hidden">
              <span className="inline-block transition-transform group-open:rotate-90" aria-hidden>&rsaquo;</span> Past competitions{' '}
              <span className="text-muted-foreground">({past.length})</span>
            </summary>
            <ul className="divide-y border-t">
              {past.map((c) => (
                <li key={c.id}>
                  <Link href={`/competitions/${c.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 hover:bg-muted/40">
                    <span className="font-medium">{c.title}</span>
                    <span className="text-sm text-muted-foreground">
                      {[c.org_name, c.start_at ? formatDate(c.start_at) : null].filter(Boolean).join(' · ')}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </>
  )
}
