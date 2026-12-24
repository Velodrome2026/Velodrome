# Plan: API for teams, seasons and riders (issue #27)

**For:** whoever reviews #27, and the owners of the issues that use it (#29, #31).
**Status:** built on branch `hillel/teams-riders-api`, 2026-12-24. Waiting for review.

Puts the real code behind `GET /api/teams` and `GET /api/riders`. The requests and responses are those of
[the API contract](../api-contract.md) (#21) and don't change.

## What we found (local dev backup, queried read-only 2026-12-24)

- The main team has roster rows for 2015-2024 and 2026, the development team for 2020-2026.
- **Main team 2025 has no rows, and 2026 has one** (Stevie Williams, on 2523). `docs/data/database.md` says
  the VM has more: 24 rows for 2025 and 27 for 2026, on 2523.
- One rider was on both teams in one season: Taj Jones, 2021.
- Hugo Houle and Hugo Hofstetter (both 2024) would share the short name "Hugo.H".

## Decisions (defaults, open to change in review)

1. **A season's name is the newest name that had started by then** (`dbo.teams.season`), not the name of the
   roster row's `team_id`: the main team's 2026 rows are on 2523, which would show as Israel - Premier Tech.
2. **Only seasons with a roster are listed**, from 2015 to the current year.
3. **A rider who moved mid-season is on both rosters**, as in `cyclists_teams`. The velodrome-data skill
   (`references/entities.md`, "Moves") says to show the later team. That suits a list of all our riders, but here
   it would leave the rider out of a roster they were on. To agree in review.
4. **A planned workout that was never ridden is not a ride.** The rule comes from the archived
   `clean_rides_cte()` and is now `ride_happened_sql()` in `data/rules.py`. #29 brings back the rest.
5. **Short names** are the first name and the first letter after it ("Tom.V" for Tom Van Asbroeck). When two
   riders on a roster would share one, both get more letters: "Hugo.Hou" and "Hugo.Hof".

No login check yet: that is #24, for every endpoint.

## Testing

- `pytest`: season names, short names, sorting, date limits, wrong input, empty season, and that the contract
  file still matches the code.
- `pytest -m integration`: rosters 2024-2026 of both teams against the `cyclists_teams` rows; a rider without
  rides; the last day of the range; a planned workout; a ride
  with only power or minute data; a rider with two roster rows or two ids; season limits; extreme dates.
- By hand: open `/docs` and request the main team's 2024 roster for a month and for the whole season.
