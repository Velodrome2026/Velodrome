"""The weight to divide a ride's power by. Every W/kg value uses this one rule, taken over from the old app.

Found in the data (2026-12-24):
- Riders weigh in irregularly. In 2026, 62% of the rides with power have a weigh-in in the four weeks before, 27% only
  an older one, 1% only the ProCyclingStats profile weight, and 10% have no weight at all.
- The profile weight is one number per rider, copied once and often a few kg off.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from statistics import fmean

from sqlalchemy import Connection, bindparam, text

WEIGHT_RANGE_KG = (45, 100)  # outside it, the value is a typing error
RECENT = timedelta(weeks=4)
RECENT_WEIGH_INS = 3


@dataclass(frozen=True)
class WeighIn:
    at: datetime
    kg: float


@dataclass(frozen=True)
class RideWeight:
    kg: float
    is_profile: bool  # from ProCyclingStats, not a weigh-in


@dataclass(frozen=True)
class RiderWeights:
    weigh_ins: Sequence[WeighIn] = field(default_factory=tuple)  # oldest first
    profile_kg: float | None = None

    def for_ride(self, start: datetime) -> RideWeight | None:
        """The mean of the last three weigh-ins in the four weeks before the ride; else the latest one before it, of
        any age; else the profile weight; else None. A weigh-in after the start never counts."""
        before = bisect_right(self.weigh_ins, start, key=lambda w: w.at)
        if before == 0:
            return None if self.profile_kg is None else RideWeight(self.profile_kg, is_profile=True)
        first_recent = bisect_left(self.weigh_ins, start - RECENT, key=lambda w: w.at)
        first = min(max(first_recent, before - RECENT_WEIGH_INS), before - 1)
        return RideWeight(fmean(w.kg for w in self.weigh_ins[first:before]), is_profile=False)


_LOW, _HIGH = WEIGHT_RANGE_KG

# metrics.athlete_id is our cyclist_id, not the TrainingPeaks id.
WEIGH_INS_SQL = text(
    f"""
    SELECT m.athlete_id AS cyclist_id, m.date_time, m.weight_in_kilograms AS kg
    FROM dbo.metrics AS m
    WHERE m.athlete_id IN :rider_ids AND m.weight_in_kilograms BETWEEN {_LOW} AND {_HIGH}
    ORDER BY m.athlete_id, m.date_time
    """
).bindparams(bindparam("rider_ids", expanding=True))

LAST_WEIGH_IN_SQL = text(
    f"SELECT MAX(m.date_time) FROM dbo.metrics AS m WHERE m.weight_in_kilograms BETWEEN {_LOW} AND {_HIGH}"
)

PROFILES_SQL = text(
    f"""
    SELECT c.cyclist_id, c.pcs_weight AS kg
    FROM dbo.cyclists AS c
    WHERE c.cyclist_id IN :rider_ids AND c.pcs_weight BETWEEN {_LOW} AND {_HIGH}
    """
).bindparams(bindparam("rider_ids", expanding=True))


def read_weights(conn: Connection, rider_ids: Sequence[int]) -> dict[int, RiderWeights]:
    """All believable weights of the riders, for `for_ride()`. A rider without any has an empty entry."""
    params = {"rider_ids": list(rider_ids)}
    weigh_ins: dict[int, list[WeighIn]] = defaultdict(list)
    for row in conn.execute(WEIGH_INS_SQL, params).mappings():
        weigh_ins[row["cyclist_id"]].append(WeighIn(row["date_time"], row["kg"]))
    profiles = {row["cyclist_id"]: row["kg"] for row in conn.execute(PROFILES_SQL, params).mappings()}
    return {rider: RiderWeights(tuple(weigh_ins[rider]), profiles.get(rider)) for rider in rider_ids}
