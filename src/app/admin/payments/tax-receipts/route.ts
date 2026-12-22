import { getSessionUser } from '@/lib/session'
import { UserError } from '@/lib/team-service'
import { taxReceiptsCsv } from '@/lib/payment-service'

export const dynamic = 'force-dynamic'

// Admins only: donor names and addresses for tax receipts.
export async function GET() {
  const user = await getSessionUser()
  if (!user) return new Response('Unauthorized', { status: 401 })
  try {
    const csv = await taxReceiptsCsv(user)
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="donation-tax-receipts-${today}.csv"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    if (err instanceof UserError) return new Response('Not found', { status: 404 })
    throw err
  }
}
