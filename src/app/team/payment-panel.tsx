'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { cancelUnpaidTeamAction, startCheckoutAction } from '@/app/teams/actions'
import { Status, useAction } from '@/components/action-ui'
import { ConfirmButton } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { checkAmount, formatMoney, needsConfirmation, parseDollars, refundPolicyText, type PaymentMode } from '@/lib/payment-rules'

type Props = {
  teamId: string
  mode: PaymentMode
  minCents: number
  options: number[]
  purpose: string
  holdText: string | null // "7:42 p.m." while the hold is active; null once it has run out
}

// The captain picks an amount and goes to Square's hosted checkout. Card details never touch our site.
export function PaymentPanel({ teamId, mode, minCents, options, purpose, holdText }: Props) {
  const [choice, setChoice] = useState<number | 'other'>(options[0])
  const [other, setOther] = useState('')
  const { pending, error, run } = useAction()
  const cancel = useAction()

  const parsed = choice === 'other' ? parseDollars(other) : ({ ok: true, cents: choice } as const)
  const cents = parsed.ok ? parsed.cents : 0
  const problem = !parsed.ok ? (other ? parsed.error : null) : checkAmount(cents, minCents)
  const canPay = parsed.ok && !problem

  const pay = (confirmed: boolean) =>
    run(() => startCheckoutAction(teamId, cents, confirmed), { refresh: false, onOk: (res) => window.location.assign(res.url) })

  return (
    <section aria-labelledby="pay-heading" className="space-y-5 rounded-xl border border-brand-yellow/40 bg-card p-5">
      <div>
        <h2 id="pay-heading" className="font-display text-xl font-semibold">Complete your payment</h2>
        <p className="mt-1 text-sm">
          {holdText
            ? <>Your spot is held until <b>{holdText}</b> (Toronto time). Teammates get their invites once payment goes through.</>
            : <>Your hold has run out, so your spot isn’t reserved. You can still pay if spots remain, which holds it again.</>}
        </p>
      </div>

      <p className="rounded-lg bg-muted/40 p-3 text-sm">
        <span className="font-medium">Where your money goes:</span> {purpose}
      </p>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Amount for your team (minimum {formatMoney(minCents)})</legend>
        <div className="flex flex-wrap gap-2">
          {options.map((o) => (
            <label key={o} className={`cursor-pointer rounded-lg border px-4 py-2 text-sm font-medium has-[:checked]:border-brand-red has-[:checked]:bg-brand-red/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring`}>
              <input type="radio" name="amount" className="sr-only" checked={choice === o} onChange={() => setChoice(o)} />
              {formatMoney(o)}
            </label>
          ))}
          <label className="cursor-pointer rounded-lg border px-4 py-2 text-sm font-medium has-[:checked]:border-brand-red has-[:checked]:bg-brand-red/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <input type="radio" name="amount" className="sr-only" checked={choice === 'other'} onChange={() => setChoice('other')} />
            Other amount
          </label>
        </div>
        {choice === 'other' && (
          <label className="block max-w-48 space-y-1.5">
            <span className="text-sm">Amount in dollars</span>
            <Input autoFocus inputMode="numeric" placeholder={String(minCents / 100)} value={other} onChange={(e) => setOther(e.target.value)} aria-invalid={!!problem} />
          </label>
        )}
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      </fieldset>

      <p className="text-xs text-muted-foreground">{refundPolicyText(mode)} You’ll pay on Square’s secure checkout page, in Canadian dollars. <a href="/terms#refunds" target="_blank" className="underline hover:text-foreground">Refund policy</a></p>

      <div className="flex flex-wrap items-center gap-3">
        {canPay && needsConfirmation(cents, minCents) ? (
          <ConfirmButton
            disabled={pending}
            destructive={false}
            message={`You’re about to pay ${formatMoney(cents)}, more than five times the ${formatMoney(minCents)} minimum. Is that the amount you meant?`}
            confirmLabel={`Yes, pay ${formatMoney(cents)}`}
            onConfirm={() => pay(true)}
          >
            Pay {formatMoney(cents)} with Square
          </ConfirmButton>
        ) : (
          <Button disabled={!canPay || pending} onClick={() => pay(false)}>
            {pending ? 'Opening Square…' : canPay ? `Pay ${formatMoney(cents)} with Square` : 'Choose an amount'}
          </Button>
        )}
        <ConfirmButton
          variant="ghost"
          disabled={cancel.pending}
          message="Cancel this registration? Your team and roster are deleted and the spot is released. Nothing has been charged."
          confirmLabel="Cancel registration"
          onConfirm={() => cancel.run(() => cancelUnpaidTeamAction(teamId), { refresh: false, onOk: () => cancel.router.push('/competitions') })}
        >
          Cancel registration
        </ConfirmButton>
      </div>
      <Status error={error ?? cancel.error} done={null} />
    </section>
  )
}

// After Square sends the captain back, the webhook usually lands within seconds: re-check for a minute.
export function PaymentProcessing() {
  const router = useRouter()
  useEffect(() => {
    let n = 0
    const t = setInterval(() => {
      if (++n > 12) return clearInterval(t)
      router.refresh()
    }, 5000)
    return () => clearInterval(t)
  }, [router])
  return (
    <p role="status" className="rounded-lg border border-brand-blue/40 bg-brand-blue/10 p-4 text-sm">
      Thanks! We’re waiting for Square to confirm your payment. This page updates on its own; it usually takes a few seconds.
    </p>
  )
}
