import { ADMIN_CONTACT_EMAIL } from "./contact"
// Payment rules shared by the browser and the server (no server-only imports).
// The browser uses them for instant feedback; the server always re-checks.

export const PAYMENT_MODES = ["free", "donation", "entry_fee"] as const
export type PaymentMode = (typeof PAYMENT_MODES)[number]

export const HOLD_MINUTES = 60
export const MAX_PAYMENT_CENTS = 100_000 // $1,000
export const CONFIRM_MULTIPLIER = 5 // ask "are you sure?" above 5× the minimum
export const REFUND_OVERDUE_DAYS = 3

export type CompetitionPayment = {
  payment_mode: PaymentMode
  payment_min_cents: number | null
  payment_suggested_cents: number[] | null
  payment_purpose: string | null
}

export const isPaid = (c: Pick<CompetitionPayment, "payment_mode">) => c.payment_mode !== "free"

// "$50", "$1,000". Amounts are always whole dollars.
export function formatMoney(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-CA")}`
}

// The buttons the captain sees: the minimum first, then the higher suggestions in order.
export function paymentOptions(c: Pick<CompetitionPayment, "payment_min_cents" | "payment_suggested_cents">): number[] {
  const min = c.payment_min_cents ?? 0
  const extra = (c.payment_suggested_cents ?? []).filter((v) => v > min)
  return [min, ...Array.from(new Set(extra)).sort((a, b) => a - b)].filter((v) => v > 0)
}

type Parsed = { ok: true; cents: number } | { ok: false; error: string }

// A whole-dollar amount typed by a person: "50", "$50", "1,000". No cents.
export function parseDollars(raw: unknown): Parsed {
  const s = String(raw ?? "").trim().replace(/^\$/, "").replace(/,/g, "")
  if (!s) return { ok: false, error: "Enter an amount." }
  if (!/^\d+$/.test(s)) return { ok: false, error: "Enter a whole-dollar amount, like 50." }
  const dollars = Number(s)
  if (!Number.isSafeInteger(dollars)) return { ok: false, error: "Enter a whole-dollar amount, like 50." }
  return { ok: true, cents: dollars * 100 }
}

export function checkAmount(cents: number, minCents: number): string | null {
  if (!Number.isInteger(cents) || cents % 100 !== 0) return "Enter a whole-dollar amount."
  if (cents < minCents) return `The minimum is ${formatMoney(minCents)}.`
  if (cents > MAX_PAYMENT_CENTS) return `The most you can pay online is ${formatMoney(MAX_PAYMENT_CENTS)}.`
  return null
}

export function needsConfirmation(cents: number, minCents: number): boolean {
  return cents > minCents * CONFIRM_MULTIPLIER
}

export function paymentModeLabel(mode: PaymentMode): string {
  return mode === "donation" ? "Donation" : mode === "entry_fee" ? "Entry fee" : "Free"
}

export function refundPolicyText(mode: PaymentMode): string {
  return mode === "donation"
    ? "This is a donation and can’t be refunded."
    : `Entry fees are refunded in full if the competition is cancelled or an organizer removes your team (except for breaking event rules). Teams can’t withdraw themselves; contact the organizer or ${ADMIN_CONTACT_EMAIL}.`
}
