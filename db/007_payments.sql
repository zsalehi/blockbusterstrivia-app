-- Paid competitions. All money goes to the BlockBusters Square account; only platform admins can
-- turn payment on. Plan and decisions: docs/plans/paid-competitions.md.

-- payment_mode: 'free', 'donation' (never refundable) or 'entry_fee' (refundable by platform admins, in Square).
-- Amounts are whole dollars stored as cents. payment_suggested_cents holds up to 2 amounts above the minimum.
alter table competitions
  add column payment_mode text not null default 'free' check (payment_mode in ('free', 'donation', 'entry_fee')),
  add column payment_min_cents integer check (payment_min_cents between 100 and 100000),
  add column payment_suggested_cents integer[] not null default '{}',
  add column payment_purpose text,
  add constraint competitions_payment_config check (payment_mode = 'free' or payment_min_cents is not null);

-- A team in a paid competition starts as 'awaiting_payment' and holds a spot until hold_expires_at.
-- 'paid_over_capacity': payment arrived after the hold lapsed and the competition had filled; an admin decides.
alter table teams
  add column payment_status text not null default 'not_required'
    check (payment_status in ('not_required', 'awaiting_payment', 'paid', 'paid_over_capacity')),
  add column hold_expires_at timestamptz;
create index teams_awaiting_payment_idx on teams (competition_id) where payment_status = 'awaiting_payment';

-- One row per checkout attempt. Team/competition names are copied in so the record survives a team
-- being removed (which is exactly when a refund may be due).
create table payments (
  id                     uuid primary key default gen_random_uuid(),
  team_id                uuid references teams (id) on delete set null,
  competition_id         uuid references competitions (id) on delete set null,
  organization_id        uuid references organizations (id) on delete set null,
  team_name              text not null,
  competition_title      text not null,
  payment_mode           text not null check (payment_mode in ('donation', 'entry_fee')),
  captain_user_id        uuid references "user" (id) on delete set null,
  captain_email          text not null,
  amount_cents           integer not null check (amount_cents > 0),
  currency               text not null default 'CAD',
  status                 text not null default 'pending' check (status in ('pending', 'completed', 'failed', 'canceled')),
  square_payment_link_id text unique,
  square_order_id        text unique,
  square_payment_id      text unique,
  checkout_url           text,
  refunded_cents         integer not null default 0,
  refund_status          text not null default 'none' check (refund_status in ('none', 'refund_due', 'refunded', 'partially_refunded')),
  refund_due_at          timestamptz,
  refund_reason          text,
  -- Something an admin must look at: 'over_capacity', 'no_team' (team gone before money arrived), 'duplicate'.
  alert                  text check (alert in ('over_capacity', 'no_team', 'duplicate')),
  alert_resolved_at      timestamptz,
  created_at             timestamptz not null default now(),
  paid_at                timestamptz
);
create index payments_team_idx on payments (team_id);
create index payments_competition_idx on payments (competition_id);
create index payments_attention_idx on payments (refund_status, alert) where refund_status = 'refund_due' or alert is not null;

-- Square is the source of truth for refunds; we keep each refund it tells us about.
create table square_refunds (
  refund_id         text primary key,
  square_payment_id text not null,
  amount_cents      integer not null,
  status            text not null,
  updated_at        timestamptz not null default now()
);
create index square_refunds_payment_idx on square_refunds (square_payment_id);

-- Every webhook event we've processed, keyed by Square's event id, so a re-delivered event is ignored.
create table square_events (
  event_id    text primary key,
  type        text not null,
  received_at timestamptz not null default now(),
  payload     jsonb not null
);
