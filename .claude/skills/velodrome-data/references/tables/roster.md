# Roster tables

## dbo.cyclists_teams
- **Grain**: one row per rider × season × team. **Key**: (`cyclist_id`, `season`, `team_id`), no
  exact duplicates.
- **Rows**: 96,897 (seasons 1946–2027, whole peloton); 310 for our teams (2015–2024).
- **Columns**: `cyclist_id`, `season` (int), `team_id`, `cyclist_status` (`rider` / `trainee`),
  `start_date`, `stop_date`.
- **Joins**: `cyclists` on `cyclist_id`, `teams` on `team_id`.
- **Gotchas**: dates are mostly whole calendar years; one rider has two spells in 2021.

## dbo.teams
- **Grain**: one row per team name (4,372; 598 distinct PCS teams). `season` is the first season of
  that name, not every season.
- **Our ids**: `src/velodrome/teams.py`.

## dbo.cyclists
- **Grain**: one row per rider. See [../entities.md](../entities.md).

## Sample queries

```sql
-- Roster size per season, with development riders
SELECT ct.season, COUNT(DISTINCT ct.cyclist_id) AS riders,
       COUNT(DISTINCT CASE WHEN ct.team_id = 5034 THEN ct.cyclist_id END) AS development
FROM dbo.cyclists_teams AS ct
WHERE ct.team_id IN (2523, 2525, 2528, 2530, 5034)
GROUP BY ct.season ORDER BY ct.season DESC;

-- Roster riders with no rides in the season
WITH ro AS (SELECT DISTINCT cyclist_id FROM dbo.cyclists_teams
            WHERE season = :season AND team_id IN (2523, 2525, 2528, 2530, 5034))
SELECT ro.cyclist_id FROM ro
LEFT JOIN dbo.workouts AS w ON w.cyclist_id = ro.cyclist_id
  AND w.workout_datetime >= DATEFROMPARTS(:season, 1, 1) AND w.workout_datetime < DATEFROMPARTS(:season + 1, 1, 1)
WHERE w.workout_id IS NULL;
```
