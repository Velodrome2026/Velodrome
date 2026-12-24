"""What kind of rider someone is, from their best power in a date range. The rule is the old app's."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any, Literal

from velodrome.data.benchmarks import BENCHMARKS, PERCENTILES

RiderClassKey = Literal["sprinter", "puncher", "climber", "time_trialist", "all_rounder", "domestique"]

P75 = PERCENTILES.index(75)
# Class, the ride metric that decides it, and the value that a ride must be above.
LIMITS: tuple[tuple[RiderClassKey, str, float], ...] = (
    ("sprinter", "power_5s_w", BENCHMARKS["W"]["5s"][P75]),
    ("puncher", "power_5min_wkg", BENCHMARKS["W/kg"]["5min"][P75]),
    ("climber", "power_20min_wkg", BENCHMARKS["W/kg"]["20min"][P75]),
    ("time_trialist", "power_20min_w", BENCHMARKS["W"]["20min"][P75]),
)
CLASS_METRICS = tuple(metric for _, metric, _ in LIMITS)


def build_rider_class(rides: Sequence[Mapping[str, Any]]) -> tuple[RiderClassKey | None, list[RiderClassKey]]:
    """The class, and the limits passed. `rides` are one rider's, from `read_rides()` with CLASS_METRICS.

    Without rides there is no class. Rides without power data make a domestique.
    """
    if not rides:
        return None, []
    strengths = [
        name for name, metric, limit in LIMITS if any(r[metric] is not None and r[metric] > limit for r in rides)
    ]
    if len(strengths) > 1:
        return "all_rounder", strengths
    return (strengths[0] if strengths else "domestique"), strengths
