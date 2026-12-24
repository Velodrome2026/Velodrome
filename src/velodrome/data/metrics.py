"""The metrics a chart can show: key, name, unit and group. The same 54 the old graph builder offered.

A key names one unit, so watts and watts per kilogram are separate metrics. Every value the API returns is
in the unit given here.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, get_args

from velodrome.data.summary import Summary

MetricGroup = Literal["training", "power", "weight", "wellness"]

# Best-power durations: key -> name. Seconds are in the names; the old app had the same 16.
POWER_DURATIONS: dict[str, str] = {
    "5s": "5 s", "10s": "10 s", "12s": "12 s", "20s": "20 s", "30s": "30 s",
    "1min": "1 min", "2min": "2 min", "5min": "5 min", "6min": "6 min", "10min": "10 min", "12min": "12 min",
    "20min": "20 min", "30min": "30 min", "60min": "1 h", "90min": "1.5 h", "180min": "3 h",
}

# The durations on the radar and in the benchmark table, and so in the power filter.
RADAR_DURATIONS = ("5s", "10s", "30s", "1min", "5min", "10min", "20min", "30min", "60min", "180min")


@dataclass(frozen=True)
class Metric:
    key: str
    name: str
    unit: str  # "" when the value has none (a ratio or a questionnaire score)
    group: MetricGroup
    adds_up: bool = False  # 80 km and 40 km make 120 km, but 200 W and 250 W don't make 450 W

    @property
    def summaries(self) -> list[Summary]:
        """The summary types that mean something for this metric."""
        return [s for s in get_args(Summary) if s != "sum" or self.adds_up]


_TRAINING = (
    Metric("distance_km", "Distance", "km", "training", adds_up=True),
    Metric("elevation_gain_m", "Elevation gain", "m", "training", adds_up=True),
    Metric("duration_h", "Time", "h", "training", adds_up=True),
    Metric("tss", "TSS", "TSS", "training", adds_up=True),
    Metric("intensity_factor", "Intensity factor (IF)", "", "training"),
    Metric("calories", "Calories", "kcal", "training", adds_up=True),
    Metric("energy_kj", "Energy", "kJ", "training", adds_up=True),
    Metric("temperature_c", "Temperature", "°C", "training"),
)

_RIDE_POWER = (
    Metric("power_average_w", "Average power", "W", "power"),
    Metric("power_normalized_w", "Normalized power", "W", "power"),
    Metric("variability_index", "Variability index", "", "power"),
)

_BEST_POWER = tuple(
    Metric(f"power_{key}_{suffix}", f"Best power {name}", unit, "power")
    for suffix, unit in (("w", "W"), ("wkg", "W/kg"))
    for key, name in POWER_DURATIONS.items()
)

_WEIGHT = (
    Metric("weight_kg", "Weight (weigh-ins)", "kg", "weight"),
    Metric("ride_weight_kg", "Weight used for W/kg", "kg", "weight"),
)

# The team's daily questionnaire (dbo.gs_rider_responses). Its answers end on 2024-08-14.
_WELLNESS = (
    Metric("sleep_hours", "Sleep hours", "h", "wellness", adds_up=True),
    Metric("sleep_quality", "Sleep quality", "", "wellness"),
    Metric("fatigue_sleep_more", "Fatigue: sleep more", "", "wellness"),
    Metric("fatigue_activity_desire", "Fatigue: activity desire", "", "wellness"),
    Metric("fatigue_level_today", "Fatigue: level today", "", "wellness"),
    Metric("mood_feeling", "Mood: feeling", "", "wellness"),
    Metric("mood_train_satisfaction", "Mood: training satisfaction", "", "wellness"),
    Metric("stress_level", "Stress level", "", "wellness"),
    Metric("travel_hours", "Travel hours", "h", "wellness", adds_up=True),
)

METRICS: dict[str, Metric] = {
    m.key: m for m in (*_TRAINING, *_RIDE_POWER, *_BEST_POWER, *_WEIGHT, *_WELLNESS)
}
