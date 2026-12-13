'use server'

import { headers } from 'next/headers'
import { sendContactMessage, type ContactInput } from '@/lib/contact-service'
import { UserError } from '@/lib/team-service'

// Public (no login needed), unlike the other actions that go through run().
export async function sendContactAction(input: ContactInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const h = await headers()
  const ip = h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0].trim() ?? null
  try {
    await sendContactMessage(input, ip)
    return { ok: true }
  } catch (err) {
    if (err instanceof UserError) return { ok: false, error: err.message }
    console.error('Contact form failed', err)
    return { ok: false, error: 'Something went wrong sending your message. Please try again in a minute.' }
  }
}
