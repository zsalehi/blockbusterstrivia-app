// Shared by the server and the check-in screen, so both agree on when a team counts as present.

// A team is checked in for a day once at least this many of its players are.
// Teams with a smaller roster than this need everyone present.
export const MIN_PLAYERS_PRESENT = 2

export function teamCheckedIn(presentCount: number, rosterSize: number): boolean {
  if (rosterSize === 0) return false
  return presentCount >= Math.min(MIN_PLAYERS_PRESENT, rosterSize)
}

// Longest a single event day can run (start to end), to catch a mistyped date.
export const MAX_DAY_HOURS = 16
export const MAX_DAYS = 20
