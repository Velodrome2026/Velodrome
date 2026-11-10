"""Cleaning rules applied when reading rides. One place, so every page counts the same way.

Found in the data (docs/data-inventory.md, profiling on 2026-11-10):
- 52 TrainingPeaks rides are stored more than once (55 extra rows): count each workout_tp_id once.
- Ride time (total_time) is in hours; a few values above 12 h are impossible for one ride.
- TSS has impossible values (up to 6,790); a stage race day is below ~600.
- Distance is in metres up to 2022 and mixed metres/kilometres in 2023: anything above 1,000 is metres.
- workouts_hrs has rows without a matching ride, so always join it from workouts, never the other way.
- dbo.cyclists.nation has a misspelling ("Great Britian", 2 riders).
- Impossible ride values: climbing above 8,000 m (130 rides above 10,000), IF above 1.6 (41),
  average power above 600 W or negative (18), NP above 700 W (12), average HR above 210 or
  below 60 bpm (493).
- There is no race flag: tags stop in 2022 and only 6 rides link to a stage. Titles are free text
  ("pre race activation" is training), so only titles that clearly name a race count (RACE_TITLE).
"""

import re

# Spelling mistakes in dbo.cyclists.nation, corrected on display (the table itself is not changed).
NATION_FIXES = {"Great Britian": "Great Britain"}

MAX_RIDE_HOURS = 12
MAX_RIDE_TSS = 1000
DISTANCE_METRES_ABOVE = 1000  # a ride longer than 1,000 km doesn't exist, so such a value is metres
MAX_ELEVATION_GAIN_M = 8000
MAX_INTENSITY_FACTOR = 1.6
MAX_AVG_POWER_W = 600
MAX_NORMALIZED_POWER_W = 700
HEART_RATE_RANGE = (60, 210)

# "Race", "Race | Tour of Britain [2.Pro]", "Race: …", "Stage 3", "Prologue". Not "pre race …",
# "race prep", "race simulation" or "race win intervals".
RACE_TITLE = re.compile(r"^\s*(race\s*($|[|:\-–])|stage\s*\d+\b|prologue\b)", re.IGNORECASE)


def is_race_title(title: str | None) -> bool:
    return bool(title and RACE_TITLE.search(title))


def clean_rides_cte(where: str) -> str:
    """SQL for a CTE body: one row per real ride, with cleaned hours, TSS, distance (km), climbing (m)
    and intensity factor.

    `where` filters dbo.workouts (alias w), e.g. "w.workout_datetime >= :start AND ...".
    Duplicates of the same TrainingPeaks ride are dropped (the first stored copy is kept).
    """
    return f"""
        SELECT ranked.* FROM (
            SELECT
                w.workout_id,
                w.cyclist_id,
                w.workout_datetime,
                w.workout_title,
                CASE WHEN w.total_time > 0 AND w.total_time <= {MAX_RIDE_HOURS} THEN w.total_time END AS hours,
                CASE WHEN w.tss_actual > 0 AND w.tss_actual <= {MAX_RIDE_TSS} THEN w.tss_actual END AS tss,
                CASE
                    WHEN w.distance > {DISTANCE_METRES_ABOVE} THEN w.distance / 1000.0
                    WHEN w.distance > 0 THEN w.distance
                END AS distance_km,
                CASE WHEN w.elevation_gain >= 0 AND w.elevation_gain <= {MAX_ELEVATION_GAIN_M} THEN w.elevation_gain END
                    AS elevation_m,
                CASE WHEN w.[IF] > 0 AND w.[IF] <= {MAX_INTENSITY_FACTOR} THEN w.[IF] END AS intensity_factor,
                ROW_NUMBER() OVER (PARTITION BY w.workout_tp_id ORDER BY w.workout_id) AS copy_number
            FROM dbo.workouts AS w
            WHERE {where}
        ) AS ranked
        WHERE ranked.copy_number = 1
    """


def power_and_hr_columns(ride_alias: str = "r") -> tuple[str, str]:
    """(select columns, joins) adding cleaned average power, NP and average HR to a rides CTE."""
    low, high = HEART_RATE_RANGE
    columns = f"""
        CASE WHEN p.power_average > 0 AND p.power_average <= {MAX_AVG_POWER_W} THEN p.power_average END AS avg_power,
        CASE WHEN p.normalized_power > 0 AND p.normalized_power <= {MAX_NORMALIZED_POWER_W} THEN p.normalized_power END
            AS normalized_power,
        CASE WHEN h.hr_average >= {low} AND h.hr_average <= {high} THEN h.hr_average END AS avg_hr,
        CASE WHEN p.power_20_minutes > 0 THEN 1 ELSE 0 END AS has_power_curve"""
    joins = f"""
        LEFT JOIN dbo.workouts_powers AS p ON p.workout_id = {ride_alias}.workout_id
        LEFT JOIN dbo.workouts_hrs AS h ON h.workout_id = {ride_alias}.workout_id"""
    return columns, joins
