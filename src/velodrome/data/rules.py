"""Cleaning rules applied when reading rides. One place, so every page counts the same way.

Found in the data (docs/data/data-inventory.md, profiling on 2026-11-10):
- 52 TrainingPeaks rides are stored more than once (55 extra rows): count each workout_tp_id once.
- Ride time (total_time) is in hours; a few values above 12 h are impossible for one ride.
- TSS has impossible values (up to 6,790); a stage race day is below ~600.
- Distance is in metres up to 2022 and mixed metres/kilometres in 2023: anything above 1,000 is metres.
- workouts_hrs has rows without a matching ride, so always join it from workouts, never the other way.
- dbo.cyclists.nation has a misspelling ("Great Britian", 2 riders).
- Impossible ride values: climbing above 8,000 m (130 rides above 10,000), IF above 1.6 (41),
  average power above 600 W or negative (18), NP above 700 W (12), average HR above 210 or
  below 60 bpm (493).
- workout_details (1-minute rows, 2023–2024 only): `mil_s_offset` is milliseconds from the start
  (elapsed, pauses included), `distance` cumulative metres, `speed` m/s, `elevation` metres.
  A 0 W or 0 rpm minute is real (coasting); a 0 bpm minute is a dropout. `power_balance` is the
  right leg's share; left share = power_left / (power_left + power_right).
- Heart rate: workouts_hrs is empty for 2023–2024, but the minute rows hold heart rate for about
  three quarters of those rides. Use the minute average when the summary has none.
- Best power above 2,500 W (any duration) is a sensor error.
- About 8% of rows (2,285 in 2022–2024) have no ride time and no recorded data: planned workouts
  that were never ridden ("Ride pre or post travel?", "Recovery flush or off if no time"). They are
  not rides. A row counts as a ride when it has a ride time, power, or minute data.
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
MAX_BEST_POWER_W = 2500
MAX_SPEED_MS = 28  # 100 km/h: a faster one-minute average is a GPS or sensor error

# Best-power columns in dbo.workouts_powers, with their duration in seconds.
BEST_POWER_COLUMNS: tuple[tuple[str, int], ...] = (
    ("power_5_seconds", 5), ("power_10_seconds", 10), ("power_12_seconds", 12), ("power_20_seconds", 20),
    ("power_30_seconds", 30), ("power_1_minute", 60), ("power_2_minutes", 120), ("power_5_minutes", 300),
    ("power_6_minutes", 360), ("power_10_minutes", 600), ("power_12_minutes", 720), ("power_20_minutes", 1200),
    ("power_30_minutes", 1800), ("power_1_hour", 3600), ("power_90_minutes", 5400), ("power_3_hours", 10800),
)

# "Race", "Race | Tour of Britain [2.Pro]", "Race: …", "Stage 3", "Prologue". Not "pre race …",
# "race prep", "race simulation" or "race win intervals".
RACE_TITLE = re.compile(r"^\s*(race\s*($|[|:\-–])|stage\s*\d+\b|prologue\b)", re.IGNORECASE)


def is_race_title(title: str | None) -> bool:
    return bool(title and RACE_TITLE.search(title))


def clean_rides_cte(where: str) -> str:
    """SQL for a CTE body: one row per real ride, with cleaned hours, TSS, distance (km), climbing (m)
    and intensity factor.

    `where` filters dbo.workouts (alias w), e.g. "w.workout_datetime >= :start AND ...".
    Duplicates of the same TrainingPeaks ride are dropped (the first stored copy is kept), and so are
    planned workouts that were never ridden (no time, no power, no minute data).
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
            WHERE ({where})
              -- A ride happened: it has a time, power or minute data (not just a plan).
              AND (w.total_time > 0
                   OR EXISTS (SELECT 1 FROM dbo.workouts_powers AS pw WHERE pw.workout_id = w.workout_id AND pw.power_average > 0)
                   OR EXISTS (SELECT 1 FROM dbo.workout_details AS dd WHERE dd.w_id = w.workout_id))
        ) AS ranked
        WHERE ranked.copy_number = 1
    """


def stream_hr_apply(ride_alias: str = "r", alias: str = "stream_hr") -> str:
    """SQL OUTER APPLY clause: average heart rate of one ride from its minute rows, as `alias.hr`.

    workouts_hrs has no heart rate for 2023–2024, but the minute rows (workout_details) often do.
    Per-ride OUTER APPLY uses the clustered index on (w_id, mil_s_offset): a team season takes about
    0.4 s, where a grouped CTE joined back to the rides took 7 s.
    """
    low, high = HEART_RATE_RANGE
    return f"""
        OUTER APPLY (
            SELECT AVG(CASE WHEN d.heart_rate >= {low} AND d.heart_rate <= {high} THEN d.heart_rate END) AS hr
            FROM dbo.workout_details AS d
            WHERE d.w_id = {ride_alias}.workout_id
        ) AS {alias}"""


def power_and_hr_columns(ride_alias: str = "r", stream_alias: str | None = None) -> tuple[str, str]:
    """(select columns, joins) adding cleaned average power, NP and average HR to a rides CTE.

    With `stream_alias`, a ride whose summary has no heart rate gets the average of its minute rows
    instead (via stream_hr_apply), and `hr_from_minutes` says so.
    """
    low, high = HEART_RATE_RANGE
    summary_hr = f"CASE WHEN h.hr_average >= {low} AND h.hr_average <= {high} THEN h.hr_average END"
    if stream_alias:
        hr = f"COALESCE({summary_hr}, {stream_alias}.hr)"
        from_minutes = f"CASE WHEN ({summary_hr}) IS NULL AND {stream_alias}.hr IS NOT NULL THEN 1 ELSE 0 END"
    else:
        hr, from_minutes = summary_hr, "0"
    columns = f"""
        CASE WHEN p.power_average > 0 AND p.power_average <= {MAX_AVG_POWER_W} THEN p.power_average END AS avg_power,
        CASE WHEN p.normalized_power > 0 AND p.normalized_power <= {MAX_NORMALIZED_POWER_W} THEN p.normalized_power END
            AS normalized_power,
        {hr} AS avg_hr,
        {from_minutes} AS hr_from_minutes,
        CASE WHEN p.power_20_minutes > 0 THEN 1 ELSE 0 END AS has_power_curve"""
    joins = f"""
        LEFT JOIN dbo.workouts_powers AS p ON p.workout_id = {ride_alias}.workout_id
        LEFT JOIN dbo.workouts_hrs AS h ON h.workout_id = {ride_alias}.workout_id"""
    if stream_alias:
        joins += stream_hr_apply(ride_alias, stream_alias)
    return columns, joins
