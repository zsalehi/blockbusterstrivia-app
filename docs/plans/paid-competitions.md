# Plan: paid competitions + competition location

Status: built 2026-12-12 (location: `db/005_location.sql`, parent emails: `db/006_guardian_email.sql`, payments: `db/007_payments.sql`).
Decisions below came out of the planning session on 2026-12-12.

Implementation notes (differences from the first draft):
- Refund state lives on the **payment** row (`payments.refund_status`), not the team, because removing a team deletes it.
  Teams only track `payment_status`: not_required / awaiting_payment / paid / paid_over_capacity.
- The payment step is the captain's team page (`/team?id=`), so a closed tab or an emailed link lands in the same place.
- A captain whose unpaid hold expired is sent back to that team (pay or cancel); the stale-team cleanup only matters
  when *another* captain wants the same team name.
- Code: `src/lib/payment-rules.ts` (shared rules), `src/lib/square.ts` (Square REST client), `src/lib/payment-service.ts`
  (checkout, webhook, refunds), `src/app/api/webhooks/square/route.ts`, `src/app/admin/payments/`.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Whose money | All payments go to the BlockBusters Square account. Only platform admins can turn on payment for a competition. Other orgs are paid out manually by us, so every payment is tagged with competition + organization and the admin portal shows per-competition totals. |
| 2 | Team vs payment order | The team is created first with status `awaiting_payment`. All checks (name, roster, age rules, capacity) run before payment. The spot is held for 60 minutes. Invites go out only after payment is confirmed. |
| 3 | Amount | One payment per team, by the captain, in CAD, whole dollars. The organizer sets the minimum plus 2 higher suggested amounts (the minimum is always option 1), and the captain can also enter any amount ≥ the minimum. Hard max $1,000. "Are you sure?" confirmation above 5× the minimum. |
| 4 | Hold messaging | Payment step + team page show "Your spot is held until 7:42 PM" (fixed Toronto time, not a countdown). The team page has a "Complete payment" button. The captain gets an email with the payment link and the hold time. |
| 5 | Payment type | Each paid competition is either a **Donation** (never refundable) or an **Entry fee** (refundable by platform admins, in Square only). The payment step shows the organizer's "where your money goes" text. |
| 6 | Refunds | Only refunds for an entry-fee team removed by an organizer, or a cancelled competition. The removed team becomes `refund_due`, all platform admins are emailed, and an admin portal "Refunds due" list links to the payment in Square. The status flips to `refunded` only when Square's webhook confirms it (never by hand). Overdue items are flagged. A partial refund done in Square shows as `partially_refunded`. |
| 7 | Removing paid donation teams | No refund flow. The organizer sees a "this team paid $X" warning, and the removal is recorded in the audit log. |
| 8 | Withdrawal | Captains can't withdraw a paid team. The team page says to contact the organizer or a platform admin. A captain *can* cancel an unpaid `awaiting_payment` team. |
| 9 | Location | One venue per competition: venue name, address, city, postal code, optional "Getting there" note. An "Open in Maps" link is built from the address (no API key). Venue + city appear on competition cards. Required for new in-person competitions. An in-person/online switch exists from the start (online: no address). |

## How payment works (Square)

1. The captain submits the registration form → `registerTeam()` runs every existing check, counting unexpired holds toward `max_teams`, then creates the team as `awaiting_payment` with `hold_expires_at = now() + 60 min`. No invites yet.
2. The captain picks an amount → the server validates it (≥ min, ≤ $1,000, whole dollars) and calls the Square **Checkout API `CreatePaymentLink`** with an order for that amount, `reference_id` = team id, and metadata holding the competition + organization ids. It stores a `payments` row (`pending`) and redirects to Square's hosted checkout. No card data touches our site.
3. Square redirects back to `/team?id=…` with a "Payment processing…" state. **The redirect proves nothing.**
4. **The Square webhook is the source of truth.** `POST /api/webhooks/square`: verify the HMAC-SHA256 signature (`x-square-hmacsha256-signature`, over the notification URL + raw body). Store the event by `event_id` (ignore repeats). On a completed `payment.updated` for our order → mark the payment `completed`, the team `paid`, then send invites and a receipt email.
5. On `refund.created` / `refund.updated` → update `refunded_cents`, and the team becomes `refunded` or `partially_refunded`.

### Edge case: paying after the hold expired

Square payment links don't expire on their own. If a captain pays an old link after their hold lapsed *and* the competition has since filled, we have their money with no spot.
- Each "Complete payment" click makes a fresh link and deletes the previous one via the API.
- If a late payment still lands on a full competition, mark the team `paid_over_capacity` and email the platform admins (they decide: squeeze in or refund).

### Edge case: stale unpaid teams

An expired unpaid team still holds its name (`unique(competition_id, name)`) and its members (one-team-per-competition trigger). When a new registration collides with a team whose hold expired more than 60 minutes ago and that never paid, the stale team is archived inside the same transaction.

Update 2026-12-23 (`db/011_unpaid_team_cleanup.sql`, `src/lib/unpaid-teams.ts`): an hourly job inside the app emails the captain of a team still unpaid 24 hours after registering, then archives the team 48 hours after that email. Archiving copies a minimal record (name, captain, roster names/emails, no phone or DOB) into `archived_teams` and deletes the live team, which frees its name and players. Organizers see these under "Removed for non-payment", with "Registered again" when the captain or name comes back, and the admin registration email flags it. Unpaid teams with an expired hold no longer count in any "X / max teams" figure or appear on the public team list. The job runs only where `JOBS_ENABLED=true` (set in docker-compose.yml).

## Schema sketch (`db/007_payments.sql; location is db/005_location.sql, parent emails db/006_guardian_email.sql`)

```sql
-- competitions
location_type        text not null default 'in_person' check (location_type in ('in_person','online'))
venue_name, address_line, city, postal_code, location_notes   text
payment_mode         text not null default 'free' check (payment_mode in ('free','donation','entry_fee'))
payment_min_cents    integer        -- required when payment_mode <> 'free'
payment_suggested_cents integer[]   -- the 2 amounts above the minimum
payment_purpose      text           -- "where your money goes", shown on the payment step

-- teams
payment_status   text not null default 'not_required' check (payment_status in
                 ('not_required','awaiting_payment','paid','paid_over_capacity',
                  'refund_due','refunded','partially_refunded'))
hold_expires_at  timestamptz
refund_due_at    timestamptz

-- payments (one row per payment link attempt)
id, team_id, competition_id, organization_id, amount_cents, currency default 'CAD',
square_payment_link_id, square_order_id, square_payment_id,
status ('pending','completed','failed','canceled'), refunded_cents default 0,
created_by, created_at, paid_at

-- square_events (dedup + audit)
event_id text primary key, type text, received_at timestamptz, payload jsonb
```

## Screens touched

- **Organizer → competition form:** location fields. Payment fields are visible to platform admins only.
- **Competition page + list cards:** venue/city, Maps link, "Entry: $50+ · donation to …" line.
- **Register team:** an extra payment step after the roster (amount picker, purpose text, hold notice, refund policy line).
- **Team page:** awaiting-payment banner + "Complete payment"; paid/refund status; "contact organizer to withdraw".
- **Organizer roster:** payment status column. Paid-team removal warning.
- **Admin portal:** per-competition money totals (collected / refunded / net), "Refunds due" list, over-capacity alerts.
- **Emails:** payment link + hold time; payment receipt; admin refund-due; admin over-capacity.
- **Terms/waiver pages:** donation vs entry-fee refund wording.

## Needed from Zaigham before building

1. A Square Developer app (sandbox first): application id, access token, location id, webhook signature key → server `.env` (never in chat).
2. Webhook URL reachable from Square: `https://test.blockbusterstrivia.com/api/webhooks/square` (or the apps-01 equivalent).
3. Charity copy: charity name, whether it's a registered charity, the exact "where your money goes" text. Without the charity itself issuing receipts, the copy must not say "tax-deductible".
4. Refund policy wording for the terms page.

## Build order

1. Location (small, independent, ships first).
2. Migration + payments service + webhook, against Square sandbox.
3. Registration payment step + team page states + emails.
4. Organizer/admin views (totals, refunds due).
5. E2E: happy path, abandoned hold, late payment over capacity, duplicate webhook, refund webhook, forged-signature webhook rejected.
