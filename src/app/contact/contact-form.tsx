'use client'

import { useState, useTransition } from 'react'
import { Turnstile } from '@/components/turnstile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { sendContactAction } from './actions'

const TEXTAREA =
  'border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30'

export function ContactForm({ turnstileSiteKey }: { turnstileSiteKey?: string }) {
  const [v, setV] = useState({ name: '', email: '', message: '', website: '' })
  const [token, setToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [pending, start] = useTransition()
  const needsCheck = !!turnstileSiteKey
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }))

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await sendContactAction({ ...v, token: token ?? undefined })
      // Turnstile tokens work once, so get a fresh one whatever happened.
      setToken(null)
      setResetKey((k) => k + 1)
      if (res.ok) setSent(true)
      else setError(res.error)
    })
  }

  if (sent) {
    return (
      <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-6">
        <p className="text-lg font-semibold">Thanks, your message is on its way.</p>
        <p className="mt-1 text-muted-foreground">We&rsquo;ll reply to {v.email} as soon as we can.</p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-xl border bg-card p-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Your name</span>
          <Input required maxLength={100} autoComplete="name" value={v.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Your email</span>
          <Input required type="email" autoComplete="email" value={v.email} onChange={(e) => set({ email: e.target.value })} />
        </label>
      </div>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Message</span>
        <textarea required minLength={10} maxLength={5000} rows={6} className={TEXTAREA} value={v.message} onChange={(e) => set({ message: e.target.value })} />
      </label>
      {/* Honeypot: hidden from people and screen readers; bots that fill every field get caught. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" name="website" value={v.website} onChange={(e) => set({ website: e.target.value })} />
        </label>
      </div>
      {needsCheck && <Turnstile siteKey={turnstileSiteKey} action="contact" onToken={setToken} onError={setError} resetKey={resetKey} />}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending || (needsCheck && !token)}>
        {pending ? 'Sending…' : 'Send message'}
      </Button>
    </form>
  )
}
