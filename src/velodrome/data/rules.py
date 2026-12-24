"""Cleaning rules applied when reading rides. One place, so every page counts the same way.

Found in the data (2026-11-10, and 2026-12-24 for the copies, temperature, calories and energy):
- About 8% of dbo.workouts rows (2,285 in 2022-2024) have no ride time and no recorded data. They are planned
  workouts that were never ridden, not rides.
- Some TrainingPeaks rides are stored more than once (52 up to 2024, 10 more in 2025). Often only the later copy has
  the time, distance and TSS, and 35 of the 52 have their copies on different days.
- Distance is in metres up to 2022, mixed in 2023, and in km from 2024.
- Sensor and typing errors: rides far above 12 h, TSS up to 6,790, climbs above 10,000 m, a highest temperature of
  100 degrees, energy up to 117 million kJ, a 3-hour best of 997 W.
"""

from __future__ import annotations

# The highest value that can be real, per ride. A value above it is left out; the ride's other values stay.
MAX_RIDE_HOURS = 12
MAX_RIDE_TSS = 1000
MAX_ELEVATION_GAIN_M = 8000
MAX_INTENSITY_FACTOR = 1.6
MAX_AVG_POWER_W = 600
MAX_NORMALIZED_POWER_W = 700
MAX_CALORIES_KCAL = 12_000
MAX_ENERGY_KJ = 12_000
TEMPERATURE_RANGE_C = (-20, 50)
DISTANCE_METRES_ABOVE = 1000  # a ride longer than 1,000 km doesn't exist, so such a value is metres

# Best power per duration (keys of POWER_DURATIONS): the dbo.workouts_powers column, and the highest value that can be
# real in watts, about 25% above the team's 99.9th percentile. They leave out values of 11 rides since 2020.
BEST_POWERS: dict[str, tuple[str, int]] = {
    "5s": ("power_5_seconds", 2100),
    "10s": ("power_10_seconds", 1850),
    "12s": ("power_12_seconds", 1750),
    "20s": ("power_20_seconds", 1500),
    "30s": ("power_30_seconds", 1300),
    "1min": ("power_1_minute", 1050),
    "2min": ("power_2_minutes", 800),
    "5min": ("power_5_minutes", 670),
    "6min": ("power_6_minutes", 640),
    "10min": ("power_10_minutes", 600),
    "12min": ("power_12_minutes", 580),
    "20min": ("power_20_minutes", 560),
    "30min": ("power_30_minutes", 540),
    "60min": ("power_1_hour", 480),
    "90min": ("power_90_minutes", 460),
    "180min": ("power_3_hours", 430),
}


def ride_happened_sql(alias: str) -> str:
    """SQL condition: this dbo.workouts row is a real ride (it has a time, power or minute data)."""
    return f"""(
        {alias}.total_time > 0
        OR EXISTS (SELECT 1 FROM dbo.workouts_powers AS pw
                   WHERE pw.workout_id = {alias}.workout_id AND pw.power_average > 0)
        OR EXISTS (SELECT 1 FROM dbo.workout_details AS dd WHERE dd.w_id = {alias}.workout_id)
    )"""


def _best_copy_sql(alias: str) -> str:
    """SQL condition: no better copy of this ride is stored, on any day.

    Better: has a ride time, then has power, then the lowest workout_id.
    """

    def score(a: str) -> str:
        return f"""(CASE WHEN {a}.total_time > 0 THEN 2 ELSE 0 END
                + CASE WHEN EXISTS (SELECT 1 FROM dbo.workouts_powers AS sp
                                    WHERE sp.workout_id = {a}.workout_id AND sp.power_average > 0) THEN 1 ELSE 0 END)"""

    return f"""NOT EXISTS (
        SELECT 1 FROM dbo.workouts AS o
        WHERE o.workout_tp_id = {alias}.workout_tp_id AND o.workout_id <> {alias}.workout_id
          AND {ride_happened_sql("o")}
          AND ({score("o")} > {score(alias)}
               OR ({score("o")} = {score(alias)} AND o.workout_id < {alias}.workout_id))
    )"""


def _up_to(column: str, highest: float) -> str:
    return f"CASE WHEN {column} > 0 AND {column} <= {highest} THEN {column} END"


def _temperature(column: str) -> str:
    low, high = TEMPERATURE_RANGE_C
    return f"CASE WHEN {column} BETWEEN {low} AND {high} THEN {column} END"


def clean_rides_cte(where: str) -> str:
    """SQL for a CTE body: one row per real ride, with a cleaned column per ride metric, named by its metric key.

    `where` filters dbo.workouts (alias w), for example "w.workout_datetime >= :start". Never put user input in it.
    An impossible value is NULL. `temperature_low_c` and `temperature_high_c` are the ride's extremes.
    """
    average = _up_to("p.power_average", MAX_AVG_POWER_W)
    normalized = _up_to("p.normalized_power", MAX_NORMALIZED_POWER_W)
    best_powers = ",\n            ".join(
        f"{_up_to(f'p.{column}', highest)} AS power_{key}_w" for key, (column, highest) in BEST_POWERS.items()
    )
    return f"""
        SELECT
            w.workout_id,
            w.cyclist_id,
            w.workout_datetime,
            CASE WHEN w.distance > {DISTANCE_METRES_ABOVE} THEN w.distance / 1000.0
                 WHEN w.distance > 0 THEN w.distance END AS distance_km,
            CASE WHEN w.elevation_gain BETWEEN 0 AND {MAX_ELEVATION_GAIN_M} THEN w.elevation_gain END
                AS elevation_gain_m,
            {_up_to("w.total_time", MAX_RIDE_HOURS)} AS duration_h,
            {_up_to("w.tss_actual", MAX_RIDE_TSS)} AS tss,
            {_up_to("w.[IF]", MAX_INTENSITY_FACTOR)} AS intensity_factor,
            {_up_to("w.calories", MAX_CALORIES_KCAL)} AS calories,
            {_up_to("w.energy", MAX_ENERGY_KJ)} AS energy_kj,
            {_temperature("w.temp_avg")} AS temperature_c,
            {_temperature("w.temp_min")} AS temperature_low_c,
            {_temperature("w.temp_max")} AS temperature_high_c,
            {average} AS power_average_w,
            {normalized} AS power_normalized_w,
            ({normalized}) / ({average}) AS variability_index,
            {best_powers}
        FROM dbo.workouts AS w
        LEFT JOIN dbo.workouts_powers AS p ON p.workout_id = w.workout_id
        WHERE ({where})
          AND {ride_happened_sql("w")}
          AND {_best_copy_sql("w")}
    """
