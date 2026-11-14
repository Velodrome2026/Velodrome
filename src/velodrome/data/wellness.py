"""Wellness (dbo.metrics) rules: one value per rider-day, believable ranges, one HRV scale.

Found in the data (2026-11-10):
- 795 rider-days have several rows, with different readings (two HRV measurements, two weigh-ins):
  averaged per day.
- Resting heart rate (`pulse`) has impossible values (up to 240 bpm): kept 30–90.
- HRV comes from different apps on different scales: HRV4Training around 10 (a log scale), WHOOP
  around 140. Some riders mix both. Per rider and season, the scale most of their readings use is
  kept and the others dropped, so a trend means something. Compare a rider with themselves only.
- Sleep: sleep_hours = deep + light + REM exactly; awake time is separate.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date, timedelta
from statistics import median
from typing import Any

# Believable daily values.
RANGES: dict[str, tuple[float, float]] = {
    "hrv": (3, 250),
    "resting_hr": (30, 90),
    "sleep_hours": (2, 14),
    "deep_h": (0, 6),
    "light_h": (0, 12),
    "rem_h": (0, 6),
    "awake_h": (0, 6),
    "weight_kg": (45, 100),
    "spo2": (80, 100),
}
HRV_SCALE_SPLIT = 20  # below: a log-type scale (HRV4Training); above: milliseconds (WHOOP, Garmin)
AVERAGE_DAYS = 7
MIN_FOR_AVERAGE = 3


@dataclass
class WellnessDay:
    day: date
    values: dict[str, float] = field(default_factory=dict)
    averages: dict[str, float] = field(default_factory=dict)  # trailing 7-day averages


def daily_values(rows: Iterable[Mapping[str, Any]]) -> dict[date, dict[str, float]]:
    """Average every believable reading per day and field."""
    sums: dict[date, dict[str, list[float]]] = {}
    for row in rows:
        day = row["day"]
        for key, (low, high) in RANGES.items():
            value = row.get(key)
            if value is None:
                continue
            value = float(value)
            if low <= value <= high and value > 0:
                sums.setdefault(day, {}).setdefault(key, []).append(value)
    return {day: {k: sum(v) / len(v) for k, v in fields.items()} for day, fields in sums.items()}


def keep_main_hrv_scale(days: dict[date, dict[str, float]]) -> int:
    """Drop HRV readings that use a different scale than most of this rider's. Returns how many."""
    values = [d["hrv"] for d in days.values() if "hrv" in d]
    if not values:
        return 0
    low_scale = sum(v < HRV_SCALE_SPLIT for v in values) > len(values) / 2
    dropped = 0
    for fields in days.values():
        if "hrv" in fields and (fields["hrv"] < HRV_SCALE_SPLIT) != low_scale:
            del fields["hrv"]
            dropped += 1
    return dropped


def with_averages(days: dict[date, dict[str, float]], keys: Iterable[str]) -> list[WellnessDay]:
    """Days in order, each with the trailing 7-day average of every key (when 3+ readings)."""
    ordered = sorted(days)
    out: list[WellnessDay] = []
    keys = list(keys)
    for day in ordered:
        start = day - timedelta(days=AVERAGE_DAYS - 1)
        averages = {}
        for key in keys:
            window = [days[d][key] for d in ordered if start <= d <= day and key in days[d]]
            if len(window) >= MIN_FOR_AVERAGE:
                averages[key] = sum(window) / len(window)
        out.append(WellnessDay(day=day, values=days[day], averages=averages))
    return out


def season_median(days: Iterable[WellnessDay], key: str) -> float | None:
    values = [d.values[key] for d in days if key in d.values]
    return median(values) if values else None
