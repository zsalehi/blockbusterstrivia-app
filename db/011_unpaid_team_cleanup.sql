-- Unpaid teams in paid competitions: a reminder 24 hours after registering, then removal 48 hours
-- after that reminder (src/lib/unpaid-teams.ts, run hourly by the app).
--
-- A removed team is archived, not just deleted. The live team row and its roster are deleted, so
-- its name and its captain are free to register again and nothing else in the app has to filter
-- archived teams out. archived_teams keeps a minimal record of who it was, so organizers can tell
-- when the same captain or team name comes back.

alter table teams add column unpaid_reminder_sent_at timestamptz;

create table archived_teams (
  id               uuid primary key,          -- the team's original id, so old /team?id= links still resolve
  competition_id   uuid not null references competitions (id) on delete cascade,
  team_name        text not null,
  captain_user_id  uuid references "user" (id) on delete set null,
  captain_email    text,
  registered_at    timestamptz,
  reminder_sent_at timestamptz,
  archived_at      timestamptz not null default now(),
  -- 'unpaid_expired': removed by the hourly job after the reminder deadline.
  -- 'unpaid_replaced': a new registration took its name (or its captain registered again) after its hold ran out.
  reason           text not null check (reason in ('unpaid_expired', 'unpaid_replaced')),
  -- Names, roles and emails only. No phone numbers or dates of birth are kept for a team that never paid.
  roster           jsonb not null default '[]'
);
create index archived_teams_competition_idx on archived_teams (competition_id, archived_at desc);
create index archived_teams_captain_idx on archived_teams (captain_user_id);
