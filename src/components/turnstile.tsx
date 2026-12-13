'use client'

import { useEffect, useRef } from 'react'

// Cloudflare Turnstile: a privacy-friendly bot check, usually invisible to real people.
// The token it produces is single-use; bump `resetKey` after each submit to get a fresh one.

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let scriptPromise: Promise<void> | null = null

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT_SRC
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      scriptPromise = null
      reject(new Error('Turnstile failed to load'))
    }
    document.head.appendChild(s)
  })
  return scriptPromise
}

export function Turnstile({
  siteKey,
  onToken,
  onError,
  resetKey = 0,
  action = 'login',
}: {
  siteKey: string
  /** Which form this protects; the server checks the token was made for this action. */
  action?: string
  onToken: (token: string | null) => void
  onError?: (message: string) => void
  resetKey?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  // Keep the latest callbacks without re-rendering the widget when they change.
  const cb = useRef({ onToken, onError })
  useEffect(() => {
    cb.current = { onToken, onError }
  })

  useEffect(() => {
    let cancelled = false
    loadScript()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return
        widget.current = window.turnstile.render(box.current, {
          sitekey: siteKey,
          theme: 'dark',
          action,
          callback: (token: string) => cb.current.onToken(token),
          'expired-callback': () => cb.current.onToken(null),
          'error-callback': () => {
            cb.current.onToken(null)
            cb.current.onError?.('The security check didn’t complete. Refresh the page and try again.')
          },
        })
      })
      .catch(() => cb.current.onError?.('The security check couldn’t load. If you use an ad or script blocker, allow challenges.cloudflare.com and refresh.'))
    return () => {
      cancelled = true
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current)
      widget.current = null
    }
  }, [siteKey, action])

  useEffect(() => {
    if (resetKey && widget.current && window.turnstile) {
      cb.current.onToken(null)
      window.turnstile.reset(widget.current)
    }
  }, [resetKey])

  return <div ref={box} className="min-h-[65px]" />
}
