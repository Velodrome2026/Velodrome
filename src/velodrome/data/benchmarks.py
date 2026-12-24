"""The benchmark levels of best power: percentiles per duration, in W and W/kg.

The only copy. The radar and its table, the rider classes and the power filter all read it.

A fixed table from the old app (`RecordPowerProfil` in its `PolarChart.tsx`), not worked out from the team's data.
The old app held two more copies, equal except for one value: 426 W for 20 min at the 75th percentile, where this
one has 425 W. 425 W is also the old limit for a time trialist (read on 2026-12-24).
"""

from __future__ import annotations

from typing import Literal

PERCENTILES = (10, 25, 50, 75, 90)

# Per duration of `RADAR_DURATIONS`: one value per percentile, in the order of `PERCENTILES`.
BENCHMARKS: dict[Literal["W", "W/kg"], dict[str, tuple[float, float, float, float, float]]] = {
    "W": {
        "5s": (995, 1091, 1202, 1344, 1529),
        "10s": (913, 991, 1113, 1240, 1385),
        "30s": (707, 766, 831, 947, 1040),
        "1min": (580, 617, 677, 744, 820),
        "5min": (432, 450, 472, 503, 531),
        "10min": (399, 414, 435, 455, 481),
        "20min": (369, 387, 403, 425, 453),
        "30min": (347, 361, 384, 406, 427),
        "60min": (310, 329, 350, 368, 398),
        "180min": (266, 281, 297, 315, 338),
    },
    "W/kg": {
        "5s": (15.71, 16.59, 17.99, 19.78, 20.83),
        "10s": (14.28, 15.24, 16.59, 17.92, 18.9),
        "30s": (10.88, 11.71, 12.62, 13.36, 14.15),
        "1min": (8.87, 9.51, 10.1, 10.74, 11.33),
        "5min": (6.52, 6.75, 7.06, 7.34, 7.65),
        "10min": (5.92, 6.19, 6.45, 6.77, 7.0),
        "20min": (5.47, 5.79, 6.03, 6.29, 6.59),
        "30min": (5.1, 5.36, 5.71, 6.02, 6.24),
        "60min": (4.71, 4.91, 5.15, 5.47, 5.76),
        "180min": (4.0, 4.27, 4.45, 4.64, 4.84),
    },
}
