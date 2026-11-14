# Entities

## Rider

- **Table**: `dbo.cyclists`, one row per rider in the whole pro peloton (22,636; from ProCyclingStats).
- **Id**: `cyclist_id` (int). Used by every other table except the gs_* team forms.
- **Our riders**: 104 distinct riders on our rosters since 2018; 80 riders in the table have a `tp_id`.
- **Name**: `full_name`, normal case ("First Last"); collapse double spaces. `cyclist_name_pcs` is a
  differently formatted copy; don't show it.
- **Nation**: full country name ("Israel", "Canada"), one known typo (see SKILL.md).
- **Birth date**: `date_of_birth`, 98% filled. Personal data: send ages (season − birth year), not dates.
- **Rarely filled**: `pcs_weight` (21%), `pcs_height`, `cyclist_label`, `image_tag`; `email`, `mobile`
  (personal, never expose).

## One rider, one id

- Three riders are stored twice (development-team id with roster rows only, and a main id with the
  rides): Marco Frigo, Derek Gee, Mason Hollyman. `src/velodrome/data/rider_ids.csv` maps extra id →
  main id. **Read the roster through `velodrome.data.identity.team_roster_sql()`**, never
  `dbo.cyclists_teams` directly, and resolve request ids with `canonical()`.
- Team-form (gs_*) names → ids: `src/velodrome/data/rider_names.csv`, used through
  `velodrome.data.names.name_map()` (statuses `auto` and `confirmed` only). See docs/data/rider-names.md.

## Team and roster

- **Teams**: `dbo.teams` (`team_id`, `team_name`, `season` = first season of that name). Our teams by
  role are in `src/velodrome/teams.py`:
  - main: 2523 Israel - Premier Tech (2022–24), 2525 Israel Start-Up Nation (2020–21),
    2528 Israel Cycling Academy (2017–19), 2530 Cycling Academy Team (2015–16)
  - development: 5034 Israel Cycling Academy (2020–23)
  - NSN names (2025–26) have no rows yet; the roster migration adds them.
- **Roster**: `dbo.cyclists_teams`, one row per rider × season × team, with `cyclist_status`
  (`rider` 301, `trainee` 9), `start_date`, `stop_date` (always filled; since 2020 almost always the
  full calendar year, so real leave dates are unknown).
- **Moves**: a rider can have two rows in one season (one known: development → main on 1 Jul 2021).
  Show the later team; keep both spells.

## Riders with rides but not on the roster that season

| Kind | Rider-seasons | Rides |
|---|---|---|
| Before joining us | 176 | 52,679 |
| After leaving us | 11 | 1,944 |
| Gap year while with us | 1 | 244 |

Exclude them from "the team in season X"; include them in a rider's own history, marked as
"before joining" or "after leaving".

## Sample queries

```sql
-- Team riders in a season (one row per rider and team spell)
SELECT ct.cyclist_id, c.full_name, ct.team_id, ct.cyclist_status, ct.start_date, ct.stop_date
FROM dbo.cyclists_teams AS ct
JOIN dbo.cyclists AS c ON c.cyclist_id = ct.cyclist_id
WHERE ct.season = :season AND ct.team_id IN (2523, 2525, 2528, 2530, 5034);

-- Seasons a rider was with us
SELECT season, team_id FROM dbo.cyclists_teams
WHERE cyclist_id = :id AND team_id IN (2523, 2525, 2528, 2530, 5034)
ORDER BY season;
```
