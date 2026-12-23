// SQL fragments for "which teams count", shared by every page that counts or lists teams.
// Pass the table alias the query uses for teams.

// A team holds a spot unless it's unpaid and its 60-minute hold has run out. This is the rule
// registration uses for max_teams, so the counts on screen match what registration enforces.
export const holdsSpot = (t = "teams") => `(${t}.payment_status <> 'awaiting_payment' or ${t}.hold_expires_at > now())`

// A team that's really in: free competitions, or paid. Public pages list only these.
export const isConfirmed = (t = "teams") => `${t}.payment_status in ('not_required', 'paid')`

// Spots taken in competition `c` (alias of competitions), for "4 / 16 teams" counts.
export const spotsTakenSql = (c = "c") =>
  `(select count(*)::int from teams t where t.competition_id = ${c}.id and ${holdsSpot("t")})`
