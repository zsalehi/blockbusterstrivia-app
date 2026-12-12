import { handleSquareWebhook } from "@/lib/payment-service"

// Square calls this for payment and refund events. It must read the raw body: the signature is
// computed over the exact bytes Square sent. A non-2xx answer makes Square retry later.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const raw = await req.text()
  try {
    const result = await handleSquareWebhook(raw, req.headers.get("x-square-hmacsha256-signature"))
    return new Response(result.body, { status: result.status })
  } catch (err) {
    console.error("Square webhook failed", err)
    return new Response("error", { status: 500 })
  }
}
