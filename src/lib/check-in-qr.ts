import "server-only"
import QRCode from "qrcode"
import { siteUrl } from "./site-url"

// The team's check-in QR code is just a link to the organizer check-in page, opened at this team.
// Any phone camera can scan it; the page itself requires an organizer login, so the code is useless to others.
export function checkInUrl(competitionId: string, teamId: string): string {
  return `${siteUrl}/organizer/competitions/${competitionId}/attendance?team=${teamId}`
}

// An SVG data URL, so it can go straight into an <img> (no innerHTML needed).
export async function checkInQrDataUrl(competitionId: string, teamId: string): Promise<string> {
  const svg = await QRCode.toString(checkInUrl(competitionId, teamId), { type: "svg", margin: 2, errorCorrectionLevel: "M" })
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
