-- Where a competition happens. One venue per competition; if it moves, edit the competition.
--   location_type: 'in_person' (needs a venue + address) or 'online' (no address).
-- Existing competitions get 'in_person' with blank address fields; the app only requires the
-- address on new competitions, and on existing ones once an address has been saved.
alter table competitions
  add column location_type  text not null default 'in_person' check (location_type in ('in_person', 'online')),
  add column venue_name     text,
  add column address_line   text,
  add column city           text,
  add column postal_code    text,
  add column location_notes text;
