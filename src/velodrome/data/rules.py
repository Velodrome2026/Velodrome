"""Cleaning rules applied when reading rides. One place, so every page counts the same way.

Found in the data (2026-11-10): about 8% of dbo.workouts rows (2,285 in 2022-2024) have no ride time and no
recorded data. They are planned workouts that were never ridden, not rides.

The other rules are listed in the velodrome-data skill. Their code (`clean_rides_cte()`) is in the git tag
archive/app-v1-2026-12-24 and comes back with the first endpoint that needs it (#29).
"""

from __future__ import annotations


def ride_happened_sql(alias: str) -> str:
    """SQL condition: this dbo.workouts row is a real ride (it has a time, power or minute data)."""
    return f"""(
        {alias}.total_time > 0
        OR EXISTS (SELECT 1 FROM dbo.workouts_powers AS pw
                   WHERE pw.workout_id = {alias}.workout_id AND pw.power_average > 0)
        OR EXISTS (SELECT 1 FROM dbo.workout_details AS dd WHERE dd.w_id = {alias}.workout_id)
    )"""
