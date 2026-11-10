"""Cleaning rules applied when reading rides. One place, so every page counts the same way.

Found in the data (docs/data-inventory.md, profiling on 2026-11-10):
- 52 TrainingPeaks rides are stored more than once (55 extra rows): count each workout_tp_id once.
- Ride time (total_time) is in hours; a few values above 12 h are impossible for one ride.
- TSS has impossible values (up to 6,790); a stage race day is below ~600.
- Distance is in metres up to 2022 and mixed metres/kilometres in 2023: anything above 1,000 is metres.
- workouts_hrs has rows without a matching ride, so always join it from workouts, never the other way.
- dbo.cyclists.nation has a misspelling ("Great Britian", 2 riders).
"""

# Spelling mistakes in dbo.cyclists.nation, corrected on display (the table itself is not changed).
NATION_FIXES = {"Great Britian": "Great Britain"}

MAX_RIDE_HOURS = 12
MAX_RIDE_TSS = 1000
DISTANCE_METRES_ABOVE = 1000  # a ride longer than 1,000 km doesn't exist, so such a value is metres


def clean_rides_cte(where: str) -> str:
    """SQL for a CTE body: one row per real ride, with cleaned hours, TSS and distance (km).

    `where` filters dbo.workouts (alias w), e.g. "w.workout_datetime >= :start AND ...".
    Duplicates of the same TrainingPeaks ride are dropped (the first stored copy is kept).
    """
    return f"""
        SELECT ranked.* FROM (
            SELECT
                w.workout_id,
                w.cyclist_id,
                w.workout_datetime,
                CASE WHEN w.total_time > 0 AND w.total_time <= {MAX_RIDE_HOURS} THEN w.total_time END AS hours,
                CASE WHEN w.tss_actual > 0 AND w.tss_actual <= {MAX_RIDE_TSS} THEN w.tss_actual END AS tss,
                CASE
                    WHEN w.distance > {DISTANCE_METRES_ABOVE} THEN w.distance / 1000.0
                    WHEN w.distance > 0 THEN w.distance
                END AS distance_km,
                ROW_NUMBER() OVER (PARTITION BY w.workout_tp_id ORDER BY w.workout_id) AS copy_number
            FROM dbo.workouts AS w
            WHERE {where}
        ) AS ranked
        WHERE ranked.copy_number = 1
    """
