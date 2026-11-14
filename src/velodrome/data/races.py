"""Race results from the team form (dbo.gs_race_results): one row per rider and race day.

Found in the data (2026-11-10):
- 1,731 rows, Jan 2022 – Feb 2025 (2023: 1,245). These are the race days staff entered in the form,
  not the team's full calendar.
- `race` names a race day: "Tour de France | Stage 12", "Paris-Nice | Stage 2 (ITT)",
  "... | Prologue", or a one-day race with no "|". A race edition = base name + season.
  Some names hold HTML entities ("&#039;") or lost accents ("Crit?rium du Dauphin?").
- `status`: F finished, DNF, DNS, OTL (outside the time limit).
- 0 means "not filled" for rank, GC rank, the 0–5 ratings and every power and ride number.
  `time`, `gap`, `gc_time`, `gc_gap`, `duration` are seconds.
- Ratings, 0–5: the DS rates fitness, race IQ, health, attitude, and whether the rider met
  expectations (Below / Met / Above); the rider rates their fitness, performance and plan execution.
- Riders are typed names (88% of rows match a rider in rider_names.csv).
"""

from __future__ import annotations

import html
import re
import unicodedata
from collections.abc import Mapping
from typing import Any

from velodrome.data.rules import MAX_AVG_POWER_W, MAX_BEST_POWER_W, MAX_ELEVATION_GAIN_M, MAX_INTENSITY_FACTOR, MAX_NORMALIZED_POWER_W, MAX_RIDE_TSS

STATUS_LABELS = {"F": "Finished", "DNF": "Did not finish", "DNS": "Did not start", "OTL": "Outside time limit"}
EXPECTATIONS = ("Below", "Met", "Above")

# Best-power columns in the form -> seconds.
BEST_COLUMNS: tuple[tuple[str, int], ...] = (
    ("_5S", 5), ("_10S", 10), ("_20S", 20), ("_30S", 30), ("_45S", 45), ("_60S", 60), ("_90S", 90),
    ("_2M", 120), ("_3M", 180), ("_4M", 240), ("_5M", 300), ("_6M", 360), ("_10M", 600), ("_12M", 720),
    ("_20M", 1200), ("_30M", 1800), ("_45M", 2700), ("_60M", 3600), ("_90M", 5400), ("_2H", 7200),
    ("_3H", 10800), ("_4H", 14400), ("_5H", 18000),
)  # fmt: skip
MAX_WKG = 30.0
MAX_RACE_KM = 350
MAX_RACE_SECONDS = 9 * 3600
RIDER_MASS_RANGE = (40.0, 100.0)
TEMP_RANGE = (-10.0, 50.0)

_STAGE = re.compile(r"^(?:stage\s*(?P<num>\d+)|(?P<prologue>prologue))\s*(?:\((?P<kind>[^)]*)\)?)?", re.IGNORECASE)


def parse_race(name: str) -> tuple[str, str | None, int | None]:
    """'Tour de France | Stage 12 (ITT)' -> ('Tour de France', 'Stage 12 (ITT)', 12).

    The prologue is stage 0. One-day races: (name, None, None).
    """
    name = " ".join(html.unescape(name).split())
    if "|" not in name:
        return name, None, None
    base, rest = (part.strip() for part in name.split("|", 1))
    m = _STAGE.match(rest)
    if not m:
        return base, rest or None, None
    number = 0 if m["prologue"] else int(m["num"])
    label = "Prologue" if m["prologue"] else f"Stage {number}"
    kind = (m["kind"] or "").strip().upper()
    if kind:
        label += f" ({kind})"
    return base, label, number


def slug(name: str) -> str:
    """'Giro d'Italia' -> 'giro-d-italia'. Lost accents ('?') are dropped."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower().replace("?", "")).strip("-")


def _positive(value: Any, high: float | None = None) -> float | None:
    if value is None:
        return None
    v = float(value)
    if v <= 0 or (high is not None and v > high):
        return None
    return v


def _int(value: Any, high: float | None = None) -> int | None:
    v = _positive(value, high)
    return None if v is None else int(round(v))


def _range(value: Any, low: float, high: float) -> float | None:
    if value is None:
        return None
    v = float(value)
    return v if low <= v <= high and v != 0 else None


def rating(value: Any) -> float | None:
    """A 0–5 rating; 0 = not rated."""
    return _positive(value, 5.0)


def expectation(value: Any) -> str | None:
    v = str(value or "").strip().capitalize()
    return v if v in EXPECTATIONS else None


def clean_result(row: Mapping[str, Any]) -> dict[str, Any]:
    """One form row -> believable values (None for unfilled or impossible)."""
    base, stage, number = parse_race(str(row["race"]))
    status = str(row.get("status") or "").strip().upper() or None
    finished = status == "F"
    mass = _range(row.get("mass"), *RIDER_MASS_RANGE)
    best = []
    for col, seconds in BEST_COLUMNS:
        watts = _positive(row.get(col), MAX_BEST_POWER_W)
        wkg = _positive(row.get(f"{col}_KG"), MAX_WKG)
        if watts is None and wkg is None:
            continue
        if wkg is None and watts is not None and mass:
            wkg = watts / mass
        best.append({"seconds": seconds, "watts": None if watts is None else round(watts), "wkg": None if wkg is None else round(wkg, 2)})
    return {
        "date": row["day"],
        "race": base,
        "slug": slug(base),
        "stage": stage,
        "stage_number": number,
        "race_class": str(row.get("class_") or "").strip() or None,
        "name": str(row["rider"]).strip(),
        "status": status,
        "rank": _int(row.get("rank")) if finished else None,
        # A placed rider with gap 0 finished on the winner's time ("s.t."), common in bunch finishes.
        "gap_s": (int(row["gap"]) if row.get("gap") is not None and 0 <= int(row["gap"]) else None) if finished and _int(row.get("rank")) else None,
        "uci_points": _int(row.get("uci_points")) or 0,
        "gc_rank": _int(row.get("gc_rank")),
        "gc_gap_s": _int(row.get("gc_gap")),
        "gc_uci_points": _int(row.get("gc_uci_points")) or 0,
        "ds_fitness": rating(row.get("ds_fitness")),
        "ds_race_iq": rating(row.get("ds_race_iq")),
        "ds_health": rating(row.get("ds_health")),
        "ds_attitude": rating(row.get("ds_attitude")),
        "ds_expectations": expectation(row.get("ds_expectations")),
        "self_fitness": rating(row.get("rider_fitness")),
        "self_performance": rating(row.get("rider_performance")),
        "self_plan_execution": rating(row.get("rider_plan_execution")),
        "duration_s": _int(row.get("duration"), MAX_RACE_SECONDS),
        "distance_km": _positive(row.get("distance"), MAX_RACE_KM),
        "climbing_m": _int(row.get("gain"), MAX_ELEVATION_GAIN_M),
        "avg_power": _int(row.get("power_average"), MAX_AVG_POWER_W),
        "normalized_power": _int(row.get("power_normalized"), MAX_NORMALIZED_POWER_W),
        "intensity_factor": _positive(row.get("IF_"), MAX_INTENSITY_FACTOR),
        "tss": _int(row.get("TSS"), MAX_RIDE_TSS),
        "kj": _int(row.get("KJ"), 10000),
        "temp_avg": _range(row.get("temp_avg"), *TEMP_RANGE),
        "mass_kg": mass,
        "best": best,
    }


def ds_score(r: Mapping[str, Any]) -> float | None:
    """Average of the DS's four ratings that were given (0–5)."""
    values = [r[k] for k in ("ds_fitness", "ds_race_iq", "ds_health", "ds_attitude") if r.get(k) is not None]
    return round(sum(values) / len(values), 2) if values else None


def self_score(r: Mapping[str, Any]) -> float | None:
    values = [r[k] for k in ("self_fitness", "self_performance", "self_plan_execution") if r.get(k) is not None]
    return round(sum(values) / len(values), 2) if values else None
