-- A competition can run over several days, e.g. Round 1 on the first Saturday and the finals on the third.
-- competitions.start_at / end_at stay as a summary (first day's start, last day's end) so existing
-- lists, age rules and "past" checks keep working; the app keeps them in step with these rows.
create table competition_days (
  id              uuid primary key default gen_random_uuid(),
  competition_id  uuid not null references competitions (id) on delete cascade,
  label           text not null check (char_length(label) between 1 and 60),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  check (ends_at > starts_at)
);
create index competition_days_comp_idx on competition_days (competition_id, starts_at);

-- One row per player checked in on a day. No row means not checked in.
-- A team counts as checked in once at least 2 of its players are (worked out by the app).
create table attendance (
  day_id          uuid not null references competition_days (id) on delete cascade,
  team_member_id  uuid not null references team_members (id) on delete cascade,
  marked_by       uuid references "user" (id) on delete set null,
  marked_at       timestamptz not null default now(),
  primary key (day_id, team_member_id)
);
create index attendance_member_idx on attendance (team_member_id);

-- Existing competitions become a single day.
insert into competition_days (competition_id, label, starts_at, ends_at)
select id, 'Competition day', start_at,
       case when end_at > start_at then end_at else start_at + interval '4 hours' end
  from competitions
 where start_at is not null;
