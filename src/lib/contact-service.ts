import "server-only"
import { emailShell, escapeHtml, sendEmail } from "./email"
import { siteUrl } from "./site-url"
import { UserError } from "./team-service"
import { checkEmail } from "./validation"

// The public contact form. Replaces the footer's mailto link so the address isn't sitting in the page
// for scrapers. Protected by Cloudflare Turnstile, a hidden honeypot field and per-IP / per-email limits.

export type ContactInput = { name?: string; email?: string; message?: string; website?: string; token?: string }

const CONTACT_TO = () => process.env.CONTACT_TO || "info@blockbusterstrivia.com"
const LIMITS = { perIp: 5, perEmail: 3, windowMs: 60 * 60 * 1000 } // per hour

// In memory: one app container, and a deploy resetting the counters is harmless.
const recent = new Map<string, number[]>()
function overLimit(key: string, max: number, now = Date.now()): boolean {
  const hits = (recent.get(key) ?? []).filter((t) => now - t < LIMITS.windowMs)
  if (hits.length >= max) {
    recent.set(key, hits)
    return true
  }
  hits.push(now)
  recent.set(key, hits)
  if (recent.size > 5000) for (const [k, v] of recent) if (!v.some((t) => now - t < LIMITS.windowMs)) recent.delete(k)
  return false
}

/** Checks a Turnstile token with Cloudflare: it must be valid, made for `action`, and on our own site. */
export async function verifyTurnstile(token: string | undefined, action: string, ip: string | null): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) return process.env.NODE_ENV !== "production" // not set up: allowed in dev only
  if (!token || token.length > 2048) return false
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return false
    const data = (await res.json()) as { success?: boolean; action?: string; hostname?: string }
    return data.success === true && data.action === action && data.hostname === new URL(siteUrl).hostname
  } catch {
    return false
  }
}

export function cleanContact(input: ContactInput) {
  const name = String(input.name ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 100)
  if (!name) throw new UserError("Please tell us your name.")
  const email = checkEmail(input.email, { required: true })
  if (!email.ok) throw new UserError(email.error)
  const message = String(input.message ?? "").trim()
  if (message.length < 10) throw new UserError("Please write a little more so we can help.")
  if (message.length > 5000) throw new UserError("Please keep your message under 5,000 characters.")
  return { name, email: email.value, message }
}

/** Returns normally for bots caught by the honeypot too, so they learn nothing. */
export async function sendContactMessage(input: ContactInput, ip: string | null): Promise<void> {
  const c = cleanContact(input)
  if (String(input.website ?? "").trim()) return // honeypot: only bots fill the hidden field

  if ((ip && overLimit(`ip:${ip}`, LIMITS.perIp)) || overLimit(`email:${c.email}`, LIMITS.perEmail)) {
    throw new UserError("You’ve sent a few messages already. Please wait a while before sending another.")
  }
  if (!(await verifyTurnstile(input.token, "contact", ip))) {
    throw new UserError("We couldn’t confirm you’re a person. Refresh the page and try again.")
  }

  await sendEmail({
    to: CONTACT_TO(),
    replyTo: c.email,
    subject: `Contact form: ${c.name}`,
    html: emailShell({
      heading: "New message from the contact form",
      preheader: c.message.slice(0, 90),
      content: `<p style="margin:0 0 12px"><strong>${escapeHtml(c.name)}</strong> &lt;${escapeHtml(c.email)}&gt;</p>
        <p style="margin:0;white-space:pre-wrap">${escapeHtml(c.message)}</p>`,
      footer: "Reply to this email to answer them directly.",
    }),
  })
}
