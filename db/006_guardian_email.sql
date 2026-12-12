-- A roster player under 18 can be listed with a parent or guardian's email instead of their own.
-- One parent's email may then repeat on a team for several children. These players get no invite
-- (the parent gets a notice instead), so the slot stays roster-only with user_id null.
alter table team_members add column guardian_email boolean not null default false;
