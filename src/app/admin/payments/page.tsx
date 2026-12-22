import type { Metadata } from 'next'
import Link from 'next/link'
import { query } from '@/lib/db'
import { requireAdminPage } from '@/lib/authz'
import { formatDate } from '@/lib/tz'
import { formatMoney, paymentModeLabel, REFUND_OVERDUE_DAYS, type PaymentMode } from '@/lib/payment-rules'
import { dashboardPaymentUrl } from '@/lib/square'
import { AcceptTeamButton, ResolveAlertButton } from './payment-controls'

export const metadata: Metadata = { title: 'Payments' }
export const dynamic = 'force-dynamic'

type Attention = {
  id: string
  team_id: string | null
  team_name: string
  competition_id: string | null
  competition_title: string
  captain_email: string
  amount_cents: number
  payment_mode: PaymentMode
  refund_status: string
  refund_due_at: Date | null
  refund_reason: string | null
  refund_overdue: boolean
  alert: string | null
  alert_resolved_at: Date | null
  square_payment_id: string | null
  team_status: string | null
}

const ALERT_TEXT: Record<string, string> = {
  over_capacity: 'Paid after the competition filled. Accept the team, or remove it from the roster to mark a refund due.',
  no_team: 'Money arrived after the team was cancelled. Refund it in Square.',
  duplicate: 'The team paid twice. Refund the extra payment in Square.',
}

export default async function AdminPayments() {
  await requireAdminPage('/admin/payments')

  const attention = await query<Attention>(
    `select p.id, p.team_id, p.team_name, p.competition_id, p.competition_title, p.captain_email, p.amount_cents,
            p.payment_mode, p.refund_status, p.refund_due_at, p.refund_reason, p.alert, p.alert_resolved_at, p.square_payment_id,
            (p.refund_status = 'refund_due' and p.refund_due_at < now() - make_interval(days => $1)) as refund_overdue,
            t.payment_status as team_status
       from payments p left join teams t on t.id = p.team_id
      where p.status = 'completed' and (p.refund_status = 'refund_due' or (p.alert is not null and p.alert_resolved_at is null))
      order by p.refund_due_at nulls last, p.paid_at`,
    [REFUND_OVERDUE_DAYS]
  )
  const totals = await query<{ competition_id: string | null; title: string; mode: PaymentMode; payments: number; collected: number; refunded: number; refunds_due: number }>(
    `select competition_id, min(competition_title) as title, min(payment_mode) as mode,
            count(*)::int as payments, sum(amount_cents)::int as collected, sum(refunded_cents)::int as refunded,
            count(*) filter (where refund_status = 'refund_due')::int as refunds_due
       from payments where status = 'completed'
      group by competition_id order by max(paid_at) desc`
  )
  const receipts = (await query<{ with_details: number; without: number }>(
    `select count(*) filter (where receipt_requested)::int as with_details, count(*) filter (where not receipt_requested)::int as without
       from payments where status = 'completed' and payment_mode = 'donation' and refund_status <> 'refunded'`
  ))[0]
  const recent = await query<{ id: string; team_name: string; competition_title: string; amount_cents: number; status: string; refund_status: string; created_at: Date }>(
    `select id, team_name, competition_title, amount_cents, status, refund_status, created_at
       from payments where status in ('completed', 'pending') order by created_at desc limit 40`
  )

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-3xl font-bold">Payments</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          All payments go to the BlockBusters Square account. Refunds are issued in the Square Dashboard; this page updates on its own when Square confirms them.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Needs attention <span className="text-muted-foreground">({attention.length})</span></h2>
        {attention.length ? (
          <ul className="space-y-3">
            {attention.map((p) => (
              <li key={p.id} className={`rounded-xl border bg-card p-4 ${p.refund_overdue ? 'border-destructive/60' : ''}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium">
                      {p.team_name} · {formatMoney(p.amount_cents)} <span className="text-muted-foreground">({paymentModeLabel(p.payment_mode)})</span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {p.competition_id ? <Link href={`/organizer/competitions/${p.competition_id}`} className="hover:underline">{p.competition_title}</Link> : p.competition_title} · captain {p.captain_email}
                    </p>
                    {p.refund_status === 'refund_due' && (
                      <p className={`text-sm ${p.refund_overdue ? 'text-destructive' : 'text-brand-yellow'}`}>
                        Refund due since {formatDate(p.refund_due_at!, 'dateTime')}{p.refund_overdue ? ` (over ${REFUND_OVERDUE_DAYS} days)` : ''}. {p.refund_reason}
                      </p>
                    )}
                    {p.alert && !p.alert_resolved_at && <p className="text-sm text-brand-yellow">{ALERT_TEXT[p.alert]}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {p.square_payment_id && (
                      <a className="text-sm text-brand-blue hover:underline" href={dashboardPaymentUrl(p.square_payment_id)} target="_blank" rel="noopener noreferrer">
                        Open in Square
                      </a>
                    )}
                    {p.alert === 'over_capacity' && p.team_id && p.team_status === 'paid_over_capacity' && <AcceptTeamButton teamId={p.team_id} name={p.team_name} />}
                    {p.alert && !p.alert_resolved_at && p.alert !== 'over_capacity' && <ResolveAlertButton paymentId={p.id} />}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Nothing to do.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">By competition</h2>
        <p className="text-sm text-muted-foreground">Amounts before Square’s processing fees. Use the net figure when paying out another organization.</p>
        <div tabIndex={0} role="region" aria-label="Totals by competition" className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className="p-3">Competition</th><th scope="col" className="p-3">Type</th><th scope="col" className="p-3 text-right">Payments</th>
                <th scope="col" className="p-3 text-right">Collected</th><th scope="col" className="p-3 text-right">Refunded</th><th scope="col" className="p-3 text-right">Net</th>
                <th scope="col" className="p-3 text-right">Refunds due</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {totals.map((t) => (
                <tr key={t.competition_id ?? t.title}>
                  <td className="p-3">{t.competition_id ? <Link href={`/organizer/competitions/${t.competition_id}`} className="hover:underline">{t.title}</Link> : `${t.title} (deleted)`}</td>
                  <td className="p-3">{paymentModeLabel(t.mode)}</td>
                  <td className="p-3 text-right">{t.payments}</td>
                  <td className="p-3 text-right">{formatMoney(t.collected)}</td>
                  <td className="p-3 text-right">{formatMoney(t.refunded)}</td>
                  <td className="p-3 text-right font-medium">{formatMoney(t.collected - t.refunded)}</td>
                  <td className="p-3 text-right">{t.refunds_due || ''}</td>
                </tr>
              ))}
              {!totals.length && <tr><td colSpan={7} className="p-3 text-muted-foreground">No payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Tax receipts</h2>
        <p className="text-sm text-muted-foreground">
          Donors enter their name, email and mailing address before paying. Download every completed donation to send to the charity that issues the receipts.
          {receipts.with_details + receipts.without > 0 && (
            <> {receipts.with_details} with receipt details{receipts.without ? `, ${receipts.without} without (paid before this was asked, or declined)` : ''}.</>
          )}
        </p>
        <a href="/admin/payments/tax-receipts" className="inline-block text-sm text-brand-blue hover:underline" download>Download donations (CSV)</a>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Recent</h2>
        <ul className="divide-y rounded-xl border bg-card">
          {recent.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{p.team_name}</span> <span className="text-muted-foreground">· {p.competition_title}</span>
              </span>
              <span className="flex items-center gap-3">
                <span>{formatMoney(p.amount_cents)}</span>
                <span className="text-muted-foreground">
                  {p.status === 'pending' ? 'checkout started' : p.refund_status === 'none' ? 'paid' : p.refund_status.replace('_', ' ')}
                </span>
                <span className="text-muted-foreground">{formatDate(p.created_at, 'monthDay')}</span>
              </span>
            </li>
          ))}
          {!recent.length && <li className="p-3 text-muted-foreground">No payments yet.</li>}
        </ul>
      </section>
    </div>
  )
}
