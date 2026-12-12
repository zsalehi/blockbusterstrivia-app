// Competition location helpers. No server-only imports: used by public pages and the organizer form.

export const LOCATION_TYPES = ["in_person", "online"] as const
export type LocationType = (typeof LOCATION_TYPES)[number]

export type CompetitionLocation = {
  location_type: LocationType
  venue_name: string | null
  address_line: string | null
  city: string | null
  postal_code: string | null
  location_notes: string | null
}

// "M5V 2T6" style. Anything that isn't a Canadian postal code is kept as typed (trimmed, upper-cased).
export function normalizePostalCode(raw: string): string | null {
  const s = raw.trim().toUpperCase().replace(/\s+/g, "")
  if (!s) return null
  return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3)}` : raw.trim().toUpperCase()
}

// "123 Main St, Toronto, ON M5V 2T6" minus whatever is blank.
export function formatAddress(loc: Pick<CompetitionLocation, "address_line" | "city" | "postal_code">): string {
  const cityLine = [loc.city, loc.postal_code].filter(Boolean).join(" ")
  return [loc.address_line, cityLine].filter(Boolean).join(", ")
}

// A plain Google Maps search link: no API key, no embedded map, nothing loaded until clicked.
export function mapsUrl(loc: CompetitionLocation): string | null {
  if (loc.location_type !== "in_person") return null
  const q = [loc.venue_name, formatAddress(loc)].filter(Boolean).join(", ")
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null
}

// Short label for cards: "Online", "North York Civic Centre · Toronto", or null when nothing is set yet.
export function locationLabel(loc: CompetitionLocation): string | null {
  if (loc.location_type === "online") return "Online"
  const label = [loc.venue_name, loc.city].filter(Boolean).join(" · ")
  return label || null
}
