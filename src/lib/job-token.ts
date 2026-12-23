import crypto from "node:crypto"

// Token for the app's own scheduled jobs (/api/jobs/*). Derived from BETTER_AUTH_SECRET, so the timer
// in src/instrumentation-node.ts and the route agree without another secret to configure.
export function jobToken(): string | null {
  const secret = process.env.BETTER_AUTH_SECRET
  return secret ? crypto.createHmac("sha256", secret).update("bbt:scheduled-jobs").digest("hex") : null
}

export function isJobRequest(header: string | null): boolean {
  const expected = jobToken()
  if (!expected || !header) return false
  const given = header.replace(/^Bearer /, "")
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
