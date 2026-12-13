'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Turnstile } from '@/components/turnstile'

export function LoginForm({ next, initialError, turnstileSiteKey }: { next: string; initialError?: string; turnstileSiteKey?: string }) {
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<string | null>(initialError ?? null)
  const [sending, setSending] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const needsCheck = !!turnstileSiteKey

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (needsCheck && !token) return setStatus('One moment: finishing the security check.')
    setStatus(null)
    setSending(true)

    const { error } = await authClient.signIn.magicLink({
      email,
      callbackURL: next,
      errorCallbackURL: '/login?error=auth',
      fetchOptions: token ? { headers: { 'x-captcha-response': token } } : undefined,
    })

    setSending(false)
    // Turnstile tokens work once: get a fresh one in case they need to send again.
    if (needsCheck) setResetKey((k) => k + 1)
    if (!error) return setStatus('Check your email for a login link.')
    if (error.status === 403 && needsCheck) return setStatus('We couldn’t confirm you’re a person. Refresh the page and try again.')
    if (error.status === 429) return setStatus(error.message || 'Too many login requests. Please wait a few minutes, then try again.')
    setStatus(error.message ?? 'Could not send the login link.')
  }

  return (
    <>
      <form onSubmit={handleLogin} className="space-y-3">
        <Input
          type="email"
          name="email"
          aria-label="Email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        {turnstileSiteKey && <Turnstile siteKey={turnstileSiteKey} onToken={setToken} onError={setStatus} resetKey={resetKey} />}
        <Button type="submit" className="w-full" disabled={sending}>
          {sending ? 'Sending…' : 'Send Magic Link'}
        </Button>
      </form>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">{status}</p>
    </>
  )
}
