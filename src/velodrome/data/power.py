"""Power-curve rules: which best-power values to trust, and which weight to divide by.

Found in the data (2026-11-10):
- The highest stored values are impossible (a 3-hour best of 997 W, 1-hour of 1,059 W; the team's
  99.9th percentiles are 333 W and 374 W). Each duration has a ceiling about 25% above that.
- 7% of rides hold a value that beats the next shorter duration by more than 2%, which a mean-max
  curve can't do; mostly at near-identical durations (5 vs 6 min, 10 vs 12 min, 60 vs 90 min).
  Such a value is dropped.
- Weight: TrainingPeaks weigh-ins (metrics.weight_in_kilograms) from 2021, else the
  ProCyclingStats profile weight (cyclists.pcs_weight), one number per rider, scraped once (~2022)
  and often a few kg off. Every team rider since 2019 has a profile weight.
- Riders log weight in bursts: a median of 6–7 weigh-in days per season (2023, 2024), mostly on
  consecutive days, and about 5 of 30 riders never. Share of 2023 / 2024 power rides with a weigh-in:
  ±60 days 63% / 67%; ±60 days or in the 180 days before 77% / 79%; the same with 365 days 84% / 83%.
  So: the nearest weigh-in within 60 days either side, else the latest one in the 180 days before
  the ride. Never one from more than 60 days after (a rider's weight moves several kg over a season),
  and no single old reading sets a whole season.
- The team's body-composition sheet (gs_rider_weights) is not used: riders are typed by surname
  only, and some test dates are filled down, so a test can't be tied to a rider reliably.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from typing import Literal

from velodrome.data.rules import BEST_POWER_COLUMNS

DURATIONS: tuple[int, ...] = tuple(seconds for _, seconds in BEST_POWER_COLUMNS)

# Highest believable best power per duration (W), about 25% above the team's 99.9th percentile.
MAX_BEST_W: dict[int, float] = {
    5: 2100, 10: 1850, 12: 1750, 20: 1500, 30: 1300, 60: 1050, 120: 800, 300: 670,
    360: 640, 600: 600, 720: 580, 1200: 560, 1800: 540, 3600: 480, 5400: 460, 10800: 430,
}
MAX_RISE = 1.02  # a longer duration may not beat the next shorter one by more than 2%

WEIGHT_RANGE = (45.0, 100.0)
WEIGHT_NEAR_DAYS = 60  # a weigh-in this close, before or after the ride: the nearest one
WEIGHT_BEFORE_DAYS = 180  # else the latest one up to this long before the ride; else the profile weight

# "measured": a TrainingPeaks weigh-in; "profile": the ProCyclingStats weight.
WeightSource = Literal["measured", "profile"]


def clean_curve(values: Mapping[int, float | None]) -> dict[int, float]:
    """One ride's best power per duration, keeping only believable values.

    Walks from the shortest duration up; a value above its ceiling, or more than 2% above the last
    kept shorter-duration value, is dropped.
    """
    kept: dict[int, float] = {}
    previous: float | None = None
    for seconds in DURATIONS:
        watts = values.get(seconds)
        if watts is None or watts <= 0 or watts > MAX_BEST_W[seconds]:
            continue
        if previous is not None and watts > previous * MAX_RISE:
            continue
        kept[seconds] = float(watts)
        previous = float(watts)
    return kept


@dataclass(frozen=True)
class Weights:
    """A rider's weigh-ins by date (one per day), and their profile weight."""

    dates: Sequence[date]  # sorted, no repeats
    kilos: Sequence[float]
    profile: float | None

    def at(self, day: date) -> tuple[float, WeightSource] | None:
        """The weight for a ride on `day`: the nearest weigh-in within 60 days before or after, else
        the latest in the 180 days before; else the profile weight; else None."""
        if self.dates:
            i = bisect_left(self.dates, day)  # dates[i - 1] < day <= dates[i]
            best: tuple[int, int] | None = None  # (gap in days, index)
            for j in (i - 1, i):
                if 0 <= j < len(self.dates):
                    gap = abs((self.dates[j] - day).days)
                    if gap <= WEIGHT_NEAR_DAYS and (best is None or gap < best[0]):
                        best = (gap, j)
            if best is None and i > 0 and (day - self.dates[i - 1]).days <= WEIGHT_BEFORE_DAYS:
                best = (0, i - 1)  # the latest reading before the ride
            if best is not None:
                return self.kilos[best[1]], "measured"
        if self.profile is not None:
            return self.profile, "profile"
        return None

    def latest(self, since: date, until: date) -> tuple[date, float] | None:
        """The latest weigh-in from `since` to `until` (both included), with its day; else None."""
        i = bisect_right(self.dates, until)
        if i and self.dates[i - 1] >= since:
            return self.dates[i - 1], self.kilos[i - 1]
        return None


def make_weights(measured: Sequence[tuple[date, float]], profile: float | None) -> Weights:
    low, high = WEIGHT_RANGE
    clean = sorted((d, float(kg)) for d, kg in measured if kg is not None and low <= kg <= high)
    # Several readings on one day: keep their average.
    by_day: dict[date, list[float]] = {}
    for d, kg in clean:
        by_day.setdefault(d, []).append(kg)
    days = sorted(by_day)
    good_profile = float(profile) if profile is not None and low <= profile <= high else None
    return Weights(dates=days, kilos=[sum(by_day[d]) / len(by_day[d]) for d in days], profile=good_profile)


def percentile(values: Sequence[float], q: float) -> float:
    """Linear-interpolation percentile (q in 0–1), as numpy's default."""
    ordered = sorted(values)
    if not ordered:
        raise ValueError("no values")
    position = (len(ordered) - 1) * q
    low = int(position)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)
