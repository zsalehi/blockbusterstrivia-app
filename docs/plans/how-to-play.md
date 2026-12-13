# How to play (replaces /schedule)

Status: built 2026-12-12. Rosters also now lock when registration closes (server-enforced).

## Why

`/schedule` described one event (men's and ladies' sessions at Zainabiyya Hall B). Dates and venues now live on each
competition, so the page goes stale. It becomes a page that explains what is true of BlockBusters everywhere, and
points to each competition for what isn't.

## Decisions

| Topic | Decision |
|---|---|
| Page job | Both: how to play the game, then how a team gets from sign-up to game day |
| Name and URL | "How to play", `/how-to-play`; `/schedule` permanently redirects there |
| Links | Main menu, footer and the homepage's second button ("View the schedule") point to How to play |
| Demo | Play one block against the computer, then a short animated replay of a finished board connecting a side |
| Answering | Multiple choice (3 options, all starting with the letter) with a real buzz race against the computer |
| Demo questions | 8 from the 2024–25 question bank, 4 Islamic and 4 general, picked at random each play (list below) |
| Fixed rules | 10 seconds to answer; buzz, steal, neutral block (true at every competition) |
| "Usually" rules | Per-game time limit (length set per competition): if time runs out the team closest to completing its path wins, a tie goes to a one-question sudden death. Tiebreakers in standings are per competition |
| Competition rules | New per-competition "Format & rules" text plus an optional "Rules document" link, editable by organizers |
| Future | Full mini-game vs the computer becomes a separate companion app later; keep demo logic reusable |

## Page outline

1. **Header**: "How to play". Lead: four players, one hexagon board, every answer starts with the letter.
2. **Try a block (interactive demo)**
   - Small board of numbered hexagons; the player picks a number.
   - The question appears with its letter ("What **I** is…"). A **Buzz** button; the computer buzzes after a few
     seconds if the player hasn't.
   - Player buzzed first: 3 choices and a 10-second countdown. Right answer claims the block (red).
     Wrong answer or time out: the computer gets the steal.
   - Computer buzzed first: it sometimes answers wrong, giving the player the steal.
   - Nobody gets it: the block turns neutral and playable again.
   - Each outcome explains the rule it just showed (buzzing, the 10 seconds, steals, neutral blocks).
   - Then "See how a game is won": a few seconds of animation filling the board until one side connects,
     with the winning path highlighted. "Play again" picks a new question.
   - Works by keyboard and screen reader; respects reduced-motion (replay becomes a static finished board).
3. **The rules** (fixed vs usually), written from the 2026 men's rules doc:
   objective, buzzers and waiting for the host, steals and neutral blocks, 10 seconds, time limit and what happens
   when it runs out, tips (spokesperson and buzzer person), conduct (no phones or aids, sportsmanship, disputes
   after the competition), roster changes only until registration closes.
4. **Every competition is different**: format, tiers, schedule, time limit and tiebreakers are set per competition,
   with a link to `/competitions` and a note that each competition page has a "Format & rules" section.
5. **From sign-up to game day**: log in with your email; the captain registers the team and roster (four players,
   ages checked against the competition's rules, a parent's email allowed for players under 18); pay if the
   competition asks (spot held 60 minutes, donation vs entry fee, refund policy link); teammates get invites (parents
   get a notice instead); captains can edit the roster until registration closes (enforced: add/remove players is refused after `registration_closes`); check the competition page for
   venue, date and format; on the day, arrive before your scheduled match.
6. **Questions?** team@blockbusterstrivia.com, and the FAQ on the homepage.

## Per-competition "Format & rules"

- `db/008_competition_rules.sql`: `competitions.rules_text text` (max ~5,000 chars) and
  `competitions.rules_url text` (https only).
- Organizer form: a "Format & rules" fieldset with a hint (format, tiers, time limit, tiebreakers) and the link field.
- Competition page: a "Format & rules" card when either is set; text keeps line breaks; the link opens in a new tab.

## Code shape (reusable for the companion app)

- `src/lib/demo-game.ts`: pure state machine for one block (pick, buzz race, answer, steal, neutral), no React.
- `src/lib/demo-questions.ts`: the question list.
- `src/app/how-to-play/`: page plus a client component for the demo; the board reuses `HexGrid`.

## Demo questions (answers verbatim from the bank; wrong choices written for the demo)

| Letter | Question | Answer | Wrong choices |
|---|---|---|---|
| I | What I is the sacred state a Muslim must enter to perform Hajj? | Ihram | Iftar, Istikhara |
| A | What A is the title given to Imam Ali (A) meaning 'Lion of God'? | Asadullah | Abu Talib, Amirul Mu'mineen |
| M | What M is the name of the Prophet mentioned most in the Quran by name? | Musa | Muhammad, Mikail |
| C | What C is the animal that taught Qabeel how to bury his murdered brother? | Crow | Camel, Cat |
| O | What O is the name of the city that houses the parliament building of Canada? | Ottawa | Ontario, Oshawa |
| S | What S is the most expensive spice in the world? | Saffron | Sumac, Sesame |
| B | What B is the number system that uses only the symbols 0 and 1? | Binary | Boolean, Byte |
| H | What H is the Japanese city that was also the victim of an atomic bomb dropped by the United States? | Hiroshima | Hokkaido, Hamamatsu |

## Not in scope

- Full mini-game (companion app, later).
- Changing the homepage hero board (it shows letters on the hexagons; real boards show numbers). Worth a look later.
