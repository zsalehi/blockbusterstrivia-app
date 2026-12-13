-- Each competition's own format and rules (tiers, pools, time limit, tiebreakers), plus an optional link
-- to a rules document. The general "How to play" page points here for anything that varies by competition.
alter table competitions
  add column rules_text text check (char_length(rules_text) <= 5000),
  add column rules_url text check (rules_url ~ '^https://');
