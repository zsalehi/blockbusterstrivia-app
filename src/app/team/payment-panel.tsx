'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { cancelUnpaidTeamAction, startCheckoutAction } from '@/app/teams/actions'
import { Status, useAction } from '@/components/action-ui'
import { ConfirmButton } from '@/components/confirm-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  checkAmount,
  checkReceipt,
  formatMoney,
  needsConfirmation,
  normalizeReceipt,
  parseDollars,
  PROVINCES,
  refundPolicyText,
  type PaymentMode,
  type ReceiptDetails,
} from '@/lib/payment-rules'

type Props = {
  teamId: string
  mode: PaymentMode
  minCents: number
  options: number[]
  purpose: string
  holdText: string | null // "7:42 p.m." while the hold is active; null once it has run out
  receiptDefaults: ReceiptDetails // the captain's details from their last donation, or just their email
}

const selectClass =
  'border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30'

// The captain picks an amount and goes to Square's hosted checkout. Card details never touch our site.
export function PaymentPanel({ teamId, mode, minCents, options, purpose, holdText, receiptDefaults }: Props) {
  const [choice, setChoice] = useState<number | 'other'>(options[0])
  const [other, setOther] = useState('')
  const { pending, error, run } = useAction()
  const cancel = useAction()

  const parsed = choice === 'other' ? parseDollars(other) : ({ ok: true, cents: choice } as const)
  const cents = parsed.ok ? parsed.cents : 0
  const problem = !parsed.ok ? (other ? parsed.error : null) : checkAmount(cents, minCents)

  // Donations only: who the tax receipt is made out to. Whoever pays may not be the captain.
  const offersReceipt = mode === 'donation'
  const [wantsReceipt, setWantsReceipt] = useState(true)
  const [receipt, setReceipt] = useState<ReceiptDetails>(receiptDefaults)
  const [tried, setTried] = useState(false) // show receipt errors only once they try to pay
  const setField = (k: keyof ReceiptDetails) => (e: { target: { value: string } }) => setReceipt((r) => ({ ...r, [k]: e.target.value }))
  const receiptToSend = offersReceipt && wantsReceipt ? normalizeReceipt(receipt) : null
  const receiptProblem = receiptToSend && checkReceipt(receiptToSend)

  const canPay = parsed.ok && !problem // an incomplete receipt is reported on click, so they can see why

  const pay = (confirmed: boolean) => {
    setTried(true)
    if (receiptProblem) return
    run(() => startCheckoutAction(teamId, cents, confirmed, receiptToSend), { refresh: false, onOk: (res) => window.location.assign(res.url) })
  }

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

      {offersReceipt && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Tax receipt</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={wantsReceipt} onChange={(e) => setWantsReceipt(e.target.checked)} className="size-4 accent-brand-red" />
            Send a tax receipt for this donation
          </label>
          {wantsReceipt && (
            <>
              <p className="text-xs text-muted-foreground">
                The receipt is made out to the person paying and emailed to them. If someone else is paying, enter their details.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="text-sm">Full name</span>
                  <Input autoComplete="name" value={receipt.name} onChange={setField('name')} />
                </label>
                <label className="space-y-1.5">
                  <span className="text-sm">Email</span>
                  <Input type="email" autoComplete="email" value={receipt.email} onChange={setField('email')} />
                </label>
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-sm">Street address</span>
                  <Input autoComplete="street-address" value={receipt.address} onChange={setField('address')} />
                </label>
                <label className="space-y-1.5">
                  <span className="text-sm">City</span>
                  <Input autoComplete="address-level2" value={receipt.city} onChange={setField('city')} />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="text-sm">Province</span>
                    <select className={selectClass} autoComplete="address-level1" value={receipt.province} onChange={setField('province')}>
                      {PROVINCES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1.5">
                    <span className="text-sm">Postal code</span>
                    <Input autoComplete="postal-code" value={receipt.postalCode} onChange={setField('postalCode')} />
                  </label>
                </div>
              </div>
              {tried && receiptProblem && <p role="alert" className="text-sm text-destructive">{receiptProblem}</p>}
            </>
          )}
        </fieldset>
      )}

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
