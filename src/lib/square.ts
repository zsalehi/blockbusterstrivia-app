import "server-only"
import crypto from "node:crypto"
import { siteUrl } from "./site-url"

// Thin client for the two Square APIs we use (Checkout payment links, and webhooks), with plain fetch.
// Settings come from the server .env; see .env.example. SQUARE_ENV is "sandbox" or "production".

const API_VERSION = process.env.SQUARE_API_VERSION || "2024-10-17"

function config() {
  const env = process.env.SQUARE_ENV === "production" ? "production" : "sandbox"
  return {
    env,
    // SQUARE_API_BASE_URL is only for automated tests (a local stand-in for Square); never set it on the server.
    baseUrl: process.env.SQUARE_API_BASE_URL || (env === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com"),
    dashboardUrl: env === "production" ? "https://app.squareup.com" : "https://app.squareupsandbox.com",
    accessToken: process.env.SQUARE_ACCESS_TOKEN ?? "",
    locationId: process.env.SQUARE_LOCATION_ID ?? "",
    webhookKey: process.env.SQUARE_WEBHOOK_SIGNATURE_KEY ?? "",
  }
}

export function squareConfigured(): boolean {
  const c = config()
  return !!(c.accessToken && c.locationId)
}

// Must be exactly the URL saved on the webhook subscription in the Square Developer Console:
// Square signs the notification URL together with the body.
export function webhookUrl(): string {
  return process.env.SQUARE_WEBHOOK_URL || `${siteUrl}/api/webhooks/square`
}

export class SquareError extends Error {
  constructor(message: string, readonly status: number, readonly detail: unknown) {
    super(message)
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const c = config()
  const res = await fetch(`${c.baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${c.accessToken}`,
      "Square-Version": API_VERSION,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : {}
  if (!res.ok) {
    const first = json?.errors?.[0]
    throw new SquareError(`Square ${method} ${path} failed: ${res.status} ${first?.code ?? ""} ${first?.detail ?? ""}`.trim(), res.status, json)
  }
  return json as T
}

export type PaymentLink = { id: string; url: string; orderId: string }

// A hosted Square checkout page for one fixed amount. `referenceId` is our payments.id, which also
// serves as the idempotency key, so retrying the same attempt can never create a second link.
export async function createPaymentLink(opts: {
  referenceId: string
  amountCents: number
  itemName: string
  note: string
  redirectUrl: string
  buyerEmail?: string
  metadata: Record<string, string>
}): Promise<PaymentLink> {
  const c = config()
  const res = await call<{ payment_link: { id: string; url: string; order_id: string } }>("POST", "/v2/online-checkout/payment-links", {
    idempotency_key: opts.referenceId,
    order: {
      location_id: c.locationId,
      reference_id: opts.referenceId,
      line_items: [{ name: opts.itemName.slice(0, 512), quantity: "1", base_price_money: { amount: opts.amountCents, currency: "CAD" } }],
      metadata: opts.metadata,
    },
    checkout_options: { redirect_url: opts.redirectUrl, ask_for_shipping_address: false, allow_tipping: false },
    pre_populated_data: opts.buyerEmail ? { buyer_email: opts.buyerEmail } : undefined,
    payment_note: opts.note.slice(0, 500),
  })
  return { id: res.payment_link.id, url: res.payment_link.url, orderId: res.payment_link.order_id }
}

// Best effort: an old link is deleted so it can't be paid later. A failure here is logged, not fatal,
// because a late payment on a dead hold is still caught when the webhook arrives.
export async function deletePaymentLink(id: string): Promise<void> {
  try {
    await call("DELETE", `/v2/online-checkout/payment-links/${encodeURIComponent(id)}`)
  } catch (err) {
    if (err instanceof SquareError && err.status === 404) return
    console.error("Could not delete Square payment link", id, err)
  }
}

export async function deletePaymentLinks(ids: (string | null)[]): Promise<void> {
  await Promise.all(ids.filter((x): x is string => !!x).map(deletePaymentLink))
}

// HMAC-SHA256 over (notification URL + raw body), base64, compared in constant time.
export function verifyWebhookSignature(rawBody: string, signature: string | null, opts?: { key?: string; url?: string }): boolean {
  const key = opts?.key ?? config().webhookKey
  if (!key || !signature) return false
  const expected = crypto.createHmac("sha256", key).update((opts?.url ?? webhookUrl()) + rawBody).digest()
  let given: Buffer
  try {
    given = Buffer.from(signature, "base64")
  } catch {
    return false
  }
  return given.length === expected.length && crypto.timingSafeEqual(given, expected)
}

// Opens the payment in the Square Dashboard, where admins issue refunds.
export function dashboardPaymentUrl(squarePaymentId: string): string {
  return `${config().dashboardUrl}/dashboard/sales/transactions/${encodeURIComponent(squarePaymentId)}`
}
