"""TrainingPeaks JSON -> rows for the existing tables. Pure functions, no database.

Rules (docs/data/tp-ingestion-spec.md, section 7):
- `workouts.distance` is always km (TP sends metres).
- Missing is None, never 0.
- `workout_details`: 1-minute buckets of elapsed time, averaged over the samples that are present.
  Heart rate 0 is a dropout (missing); GPS without both coordinates, or at 0,0, is missing.
  0 W and 0 rpm are real (coasting).
- No heart-rate mean-maxes from TP but heart rate in the stream: compute them from the stream.

TP field names: the parsers look keys up case-insensitively and accept the known spellings. The
exact shapes are confirmed against recorded responses in the pilot (tests/fixtures/tp); anything a
parser doesn't recognise is ignored and reported in `unknown`, never guessed into a column.
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, time
from typing import Any

BIKE_TYPES = frozenset({"bike"})

# Best-effort durations (seconds) -> column suffix, as in workouts_powers / _hrs / _speeds / _cadences.
DURATIONS: dict[int, str] = {
    5: "5_seconds", 10: "10_seconds", 12: "12_seconds", 20: "20_seconds", 30: "30_seconds",
    60: "1_minute", 120: "2_minutes", 300: "5_minutes", 360: "6_minutes", 600: "10_minutes",
    720: "12_minutes", 1200: "20_minutes", 1800: "30_minutes", 3600: "1_hour", 5400: "90_minutes",
    10800: "3_hours",
}  # fmt: skip

# Stream kind -> (column prefix in its table, number of zones, integer columns?)
KINDS = {
    "power": ("power", 6),
    "hr": ("hr", 5),
    "speed": ("speed", 7),
    "cadence": ("cadence", 0),
}

DETAIL_COLUMNS = (
    "cadence", "distance", "elevation", "position_lat", "position_long", "heart_rate", "power",
    "speed", "temperature", "power_balance", "power_left", "power_right",
)  # fmt: skip

# Normalised TP sample key -> workout_details column
_DETAIL_ALIASES = {
    "power": "power", "watts": "power",
    "heartrate": "heart_rate", "hr": "heart_rate",
    "cadence": "cadence", "rpm": "cadence",
    "speed": "speed", "velocity": "speed",
    "distance": "distance",
    "elevation": "elevation", "altitude": "elevation",
    "latitude": "position_lat", "lat": "position_lat", "positionlat": "position_lat",
    "longitude": "position_long", "lon": "position_long", "lng": "position_long", "positionlong": "position_long",
    "temperature": "temperature", "temp": "temperature",
    "powerbalance": "power_balance", "leftrightbalance": "power_balance", "balance": "power_balance",
    "powerleft": "power_left", "leftpower": "power_left",
    "powerright": "power_right", "rightpower": "power_right",
}  # fmt: skip
_OFFSET_KEYS = ("millisecondoffset", "millisecondsoffset", "offsetms", "offset", "timeoffset")

# dbo.metrics columns: name -> kind ("f" float, "i" int, "s<len>" varchar)
METRIC_COLUMNS: dict[str, str] = {
    "time_zone_id": "s100", "upload_client": "s100", "appetite": "s300", "blood_glucose": "i", "BMI": "f",
    "BMR": "f", "diastolic": "i", "Fatigue": "s20", "HRV": "f", "hydration_level": "s20", "injury": "s20",
    "insulin_units": "f", "insulin_type": "s300", "menstruation": "s20", "mood": "s20", "motivation": "s20",
    "muscle_mass": "f", "notes": "s1000", "number_times_woken": "i", "overall_feeling": "s20",
    "percen_fat": "f", "pulse": "i", "restwise_score": "s20", "RMR": "f", "sickness": "s20",
    "skin_fold": "f", "sleep_elevation_in_meters": "f", "sleep_hours": "f", "sleep_quality": "s20",
    "soreness": "s20", "SPO2": "f", "steps": "i", "stress": "s20", "systolic": "i",
    "time_in_deep_sleep": "f", "time_in_light_sleep": "f", "time_in_rem_sleep": "f",
    "total_time_awake": "f", "urine_color": "s20", "water_consumption": "f", "water_percent": "f",
    "weight_in_kilograms": "f", "yesterdays_training": "s50",
}  # fmt: skip
_METRIC_ALIASES = {
    "percentfat": "percen_fat", "bodyfat": "percen_fat", "fatpercent": "percen_fat",
    "restinghr": "pulse", "restingheartrate": "pulse", "rhr": "pulse",
    "weight": "weight_in_kilograms", "weightkg": "weight_in_kilograms", "weightkilograms": "weight_in_kilograms",
    "spo2": "SPO2", "oxygensaturation": "SPO2",
    "sleephrs": "sleep_hours", "timeinremsleep": "time_in_rem_sleep", "timeinlightsleep": "time_in_light_sleep",
    "timeindeepsleep": "time_in_deep_sleep", "timezone": "time_zone_id",
}  # fmt: skip


def norm(key: str) -> str:
    return re.sub(r"[^a-z0-9]", "", key.lower())


def get(d: Mapping[str, Any] | None, *names: str) -> Any:
    """d[name] for the first of `names` present, matching keys case- and punctuation-insensitively."""
    if not d:
        return None
    lookup = {norm(k): v for k, v in d.items()}
    for name in names:
        value = lookup.get(norm(name))
        if value is not None:
            return value
    return None


def num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def pos(value: Any) -> float | None:
    """A number > 0, else None (for values where 0 means 'not measured')."""
    f = num(value)
    return f if f is not None and f > 0 else None


def as_int(value: Any) -> int | None:
    f = num(value)
    return None if f is None else int(round(f))


def parse_dt(value: Any) -> datetime | None:
    """TP datetime -> naive datetime in the rider's local time (a UTC offset, if any, is dropped)."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None, microsecond=0)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day)
    s = str(value).strip()
    if not s:
        return None
    s = re.sub(r"(Z|[+-]\d{2}:?\d{2})$", "", s)
    s = re.sub(r"(\.\d{6})\d+", r"\1", s)  # .NET writes 7 fraction digits
    try:
        return datetime.fromisoformat(s).replace(microsecond=0)
    except ValueError:
        return None


def text(value: Any, length: int) -> str | None:
    if value is None:
        return None
    if isinstance(value, (list, tuple)):
        value = ",".join(str(v) for v in value if v is not None)
    s = str(value).strip()
    return s[:length] if s else None


# --- workouts ------------------------------------------------------------------------------


def workout_id(w: Mapping[str, Any]) -> int | None:
    return as_int(get(w, "Id", "WorkoutId"))


def workout_type(w: Mapping[str, Any]) -> str | None:
    return text(get(w, "WorkoutType", "WorkoutTypeValue", "Type"), 10)


def is_bike(w: Mapping[str, Any]) -> bool:
    return (workout_type(w) or "").lower() in BIKE_TYPES


def is_ridden(w: Mapping[str, Any]) -> bool:
    """Has anything measured. Planned workouts that were never done have only *Planned fields."""
    return any(
        pos(get(w, key)) is not None
        for key in ("TotalTime", "Distance", "TssActual", "PowerAverage", "HeartRateAverage", "VelocityAverage")
    )


def workout_start(w: Mapping[str, Any]) -> datetime | None:
    return parse_dt(get(w, "StartTime")) or parse_dt(get(w, "WorkoutDay"))


def last_modified(w: Mapping[str, Any]) -> datetime | None:
    return parse_dt(get(w, "LastModifiedDate", "LastModified"))


def _km(value: Any) -> float | None:
    metres = num(value)
    return None if metres is None else metres / 1000.0


def workout_row(w: Mapping[str, Any], cyclist_id: int) -> dict[str, Any]:
    """One dbo.workouts row (all columns the importer owns; workout_id comes from the DB)."""
    start = workout_start(w)
    start_time = parse_dt(get(w, "StartTime"))
    return {
        "workout_tp_id": workout_id(w),
        "cyclist_id": cyclist_id,
        "workout_datetime": start,
        "workout_week": start.isocalendar().week if start else None,
        "workout_month": start.month if start else None,
        "workout_title": text(get(w, "Title"), 500),
        "tags": text(get(w, "Tags"), 100),
        "workout_type": workout_type(w),
        "start_time": time(start_time.hour, start_time.minute, start_time.second) if start_time else None,
        "start_time_planned": parse_dt(get(w, "StartTimePlanned")),
        "completed": None if get(w, "Completed") is None else int(bool(get(w, "Completed"))),
        "last_modified_date": last_modified(w),
        "total_time": num(get(w, "TotalTime")),
        "distance": _km(get(w, "Distance")),
        "elevation_gain": num(get(w, "ElevationGain")),
        "elevation_loss": num(get(w, "ElevationLoss")),
        "elevation_average": num(get(w, "ElevationAverage")),
        "elevation_maximum": num(get(w, "ElevationMaximum")),
        "elevation_minimum": num(get(w, "ElevationMinimum")),
        "temp_avg": num(get(w, "TempAvg")),
        "temp_min": num(get(w, "TempMin")),
        "temp_max": num(get(w, "TempMax")),
        "energy": num(get(w, "Energy")),
        "calories": as_int(get(w, "Calories")),
        "IF": num(get(w, "IF")),
        "tss_actual": num(get(w, "TssActual")),
        "tss_calculation_method": text(get(w, "TssCalculationMethod"), 10),
        "torque_average": num(get(w, "TorqueAverage")),
        "torque_maximum": num(get(w, "TorqueMaximum")),
        "total_time_planned": num(get(w, "TotalTimePlanned")),
        "distance_planned": _km(get(w, "DistancePlanned")),
        "distance_customized": _km(get(w, "DistanceCustomized")),
        "calories_planned": as_int(get(w, "CaloriesPlanned")),
        "TSS_planned": num(get(w, "TssPlanned")),
        "IF_planned": num(get(w, "IfPlanned")),
        "energy_planned": num(get(w, "EnergyPlanned")),
        "elevation_gain_planned": num(get(w, "ElevationGainPlanned")),
    }


# --- mean-maxes and zones --------------------------------------------------------------------


def kind_of(type_value: Any) -> str | None:
    t = norm(str(type_value or ""))
    if t in ("power", "watts"):
        return "power"
    if t in ("hr", "heartrate", "heart"):
        return "hr"
    if t in ("cadence", "rpm"):
        return "cadence"
    if t in ("speed", "velocity", "pace"):
        return "speed"
    return None


_LABEL = re.compile(r"(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)$", re.I)


def label_seconds(label: Any) -> int | None:
    """'MM5Sec' -> 5, 'MM20Min' -> 1200, 'MM1Hour' -> 3600, '90 min' -> 5400."""
    s = re.sub(r"^mm", "", str(label or "").strip(), flags=re.I)
    m = _LABEL.search(s)
    if not m:
        return None
    value, unit = float(m.group(1)), m.group(2).lower()
    factor = 1 if unit.startswith("s") else 3600 if unit.startswith("h") else 60
    return int(round(value * factor))


def _typed_lists(obj: Any) -> Iterator[tuple[str, Mapping[str, Any], list[Mapping[str, Any]]]]:
    """Every dict that has a Type and a list of dicts: (kind, the dict, the list)."""
    if isinstance(obj, Mapping):
        kind = kind_of(get(obj, "Type", "Name"))
        if kind:
            for value in obj.values():
                if isinstance(value, list) and value and all(isinstance(v, Mapping) for v in value):
                    yield kind, obj, value
        for value in obj.values():
            if isinstance(value, (Mapping, list)):
                yield from _typed_lists(value)
    elif isinstance(obj, list):
        for item in obj:
            yield from _typed_lists(item)


def parse_meanmaxes(data: Any) -> dict[str, dict[int, float]]:
    """{'power': {5: 812.0, 60: 520.0, …}, 'hr': {…}, …} from a /meanmaxes response."""
    out: dict[str, dict[int, float]] = {}
    for kind, _, items in _typed_lists(data):
        for item in items:
            seconds = label_seconds(get(item, "Label", "Name", "Duration"))
            value = num(get(item, "Value", "MeanMax"))
            if seconds in DURATIONS and value is not None and value > 0:
                out.setdefault(kind, {})[seconds] = value
    return out


@dataclass
class Zones:
    zones: list[tuple[float | None, float | None, float | None]] = field(default_factory=list)  # (min, max, seconds)
    maximum: float | None = None
    resting: float | None = None
    threshold: float | None = None


def parse_timeinzones(data: Any) -> dict[str, Zones]:
    out: dict[str, Zones] = {}
    for kind, parent, items in _typed_lists(data):
        if not any(get(i, "Minimum", "Min", "Maximum", "Max") is not None for i in items):
            continue  # zones have bounds; a mean-max list (Label/Value) doesn't
        z = Zones(
            maximum=num(get(parent, "Maximum")),
            resting=num(get(parent, "Resting")),
            threshold=num(get(parent, "Threshold")),
        )
        for item in items:
            z.zones.append(
                (num(get(item, "Minimum", "Min")), num(get(item, "Maximum", "Max")), num(get(item, "Seconds", "Value", "Time")))
            )
        out[kind] = z
    return out


def summary_rows(
    w: Mapping[str, Any],
    meanmaxes: dict[str, dict[int, float]],
    zones: dict[str, Zones],
    stream: list[dict[str, Any]] | None = None,
) -> dict[str, dict[str, Any]]:
    """Rows for workouts_powers, workouts_hrs, workouts_speeds, workouts_cadences (without workout_id)."""
    hr_mm = meanmaxes.get("hr") or {}
    hr_avg, hr_max, hr_min = pos(get(w, "HeartRateAverage")), pos(get(w, "HeartRateMaximum")), pos(get(w, "HeartRateMinimum"))
    if stream and not hr_mm:
        hr_mm = stream_meanmax(stream, "heart_rate", positive_only=True)
        values = [s["heart_rate"] for s in stream if (s.get("heart_rate") or 0) > 0]
        if values:
            hr_avg = hr_avg or sum(values) / len(values)
            hr_max = hr_max or max(values)
            hr_min = hr_min or min(values)

    rows = {
        "workouts_powers": {
            "power_average": pos(get(w, "PowerAverage")),
            "power_maximum": pos(get(w, "PowerMaximum")),
            "normalized_power": pos(get(w, "NormalizedPower")),
        },
        "workouts_hrs": {"hr_average": hr_avg, "hr_maximum": _i(hr_max), "hr_minimum": _i(hr_min)},
        "workouts_speeds": {
            "speed_average": pos(get(w, "VelocityAverage")),
            "speed_maximum": pos(get(w, "VelocityMaximum")),
            "normalized_speed": pos(get(w, "NormalizedSpeedActual", "NormalizedSpeed")),
            "speed_planned": pos(get(w, "VelocityPlanned")),
        },
        "workouts_cadences": {
            "cadence_average": as_int(pos(get(w, "CadenceAverage"))),
            "cadence_maximum": as_int(pos(get(w, "CadenceMaximum"))),
        },
    }
    tables = {"power": "workouts_powers", "hr": "workouts_hrs", "speed": "workouts_speeds", "cadence": "workouts_cadences"}
    for kind, table in tables.items():
        prefix, n_zones = KINDS[kind]
        values = hr_mm if kind == "hr" else meanmaxes.get(kind) or {}
        integer = kind in ("hr", "cadence")
        for seconds, suffix in DURATIONS.items():
            v = values.get(seconds)
            rows[table][f"{prefix}_{suffix}"] = _i(v) if integer else v
        if n_zones:
            z = zones.get(kind) or Zones()
            for i in range(1, n_zones + 1):
                lo, hi, secs = z.zones[i - 1] if i <= len(z.zones) else (None, None, None)
                rows[table][f"{prefix}_zone_{i}"] = secs
                rows[table][f"{prefix}_zone_{i}_min"] = _i(lo) if kind == "hr" else lo
                rows[table][f"{prefix}_zone_{i}_max"] = _i(hi) if kind == "hr" else hi
            rows[table][f"{prefix}_zone_maximum"] = z.maximum
            rows[table][f"{prefix}_zone_resting"] = z.resting
            rows[table][f"{prefix}_zone_threshold"] = z.threshold
    return rows


def _i(value: float | None) -> int | None:
    return None if value is None else int(round(value))


# --- the 1-second stream ----------------------------------------------------------------------


def parse_samples(data: Any) -> list[dict[str, Any]]:
    """/details -> [{'offset_ms': 0, 'power': 210.0, 'heart_rate': 131.0, …}, …] sorted by offset.

    Accepts a list of sample objects (anywhere in the response) or a column layout
    ({'MillisecondOffset': [...], 'Power': [...]}).
    """
    rows = _sample_list(data)
    if rows is None:
        return []
    out = []
    for raw in rows:
        offset = None
        sample: dict[str, Any] = {}
        for key, value in raw.items():
            k = norm(key)
            if k in _OFFSET_KEYS:
                offset = num(value)
            elif k in _DETAIL_ALIASES:
                sample[_DETAIL_ALIASES[k]] = num(value)
        if offset is None:
            continue
        sample["offset_ms"] = int(offset)
        out.append(sample)
    out.sort(key=lambda s: s["offset_ms"])
    return out


def _sample_list(data: Any) -> list[Mapping[str, Any]] | None:
    if isinstance(data, list) and data and isinstance(data[0], Mapping) and _has_offset(data[0]):
        return data
    if isinstance(data, Mapping):
        if _has_offset(data):
            columns = {k: v for k, v in data.items() if isinstance(v, list)}
            if columns and any(norm(k) in _OFFSET_KEYS for k in columns):
                length = max(len(v) for v in columns.values())
                return [{k: (v[i] if i < len(v) else None) for k, v in columns.items()} for i in range(length)]
        for value in data.values():
            found = _sample_list(value)
            if found:
                return found
    if isinstance(data, list):
        for item in data:
            if isinstance(item, (Mapping, list)):
                found = _sample_list(item)
                if found:
                    return found
    return None


def _has_offset(d: Mapping[str, Any]) -> bool:
    return any(norm(k) in _OFFSET_KEYS for k in d)


def minute_rows(samples: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """1-minute workout_details rows (without w_id), averaging only the samples that are present."""
    buckets: dict[int, dict[str, list[float]]] = {}
    for s in samples:
        b = buckets.setdefault(s["offset_ms"] // 60_000, {c: [] for c in DETAIL_COLUMNS})
        for col in DETAIL_COLUMNS:
            if col in ("position_lat", "position_long"):
                continue
            v = s.get(col)
            if v is None or (col == "heart_rate" and v <= 0):
                continue
            b[col].append(v)
        lat, lon = s.get("position_lat"), s.get("position_long")
        if lat is not None and lon is not None and not (lat == 0 and lon == 0):
            b["position_lat"].append(lat)
            b["position_long"].append(lon)
    rows = []
    for minute in sorted(buckets):
        row: dict[str, Any] = {"mil_s_offset": minute * 60_000}
        for col, values in buckets[minute].items():
            row[col] = sum(values) / len(values) if values else None
        rows.append(row)
    return rows


def stream_meanmax(samples: list[dict[str, Any]], column: str, *, positive_only: bool = False) -> dict[int, float]:
    """Best average of `column` over each duration in DURATIONS, from the 1-second stream.

    Samples are placed on a 1-second grid by offset; a window counts only if at least 90% of its
    seconds have a value, and it averages the values present.
    """
    grid: dict[int, float] = {}
    for s in samples:
        v = s.get(column)
        if v is None or (positive_only and v <= 0):
            continue
        grid[s["offset_ms"] // 1000] = v
    if not grid:
        return {}
    start, end = min(grid), max(grid)
    n = end - start + 1
    sums = [0.0] * (n + 1)
    counts = [0] * (n + 1)
    for i in range(n):
        v = grid.get(start + i)
        sums[i + 1] = sums[i] + (v or 0.0)
        counts[i + 1] = counts[i] + (v is not None)
    best: dict[int, float] = {}
    for seconds in DURATIONS:
        if seconds > n:
            break
        top = None
        for i in range(n - seconds + 1):
            c = counts[i + seconds] - counts[i]
            if c >= 0.9 * seconds:
                avg = (sums[i + seconds] - sums[i]) / c
                if top is None or avg > top:
                    top = avg
        if top is not None:
            best[seconds] = top
    return best


# --- metrics -------------------------------------------------------------------------------

_METRIC_BY_NORM = {norm(c): c for c in METRIC_COLUMNS} | _METRIC_ALIASES


@dataclass
class MetricRow:
    date_time: datetime
    values: dict[str, Any]
    unknown: set[str] = field(default_factory=set)


def parse_metrics(data: Any) -> list[MetricRow]:
    """/v2/metrics -> one MetricRow per measurement time. Rows with no known value are dropped."""
    items = data if isinstance(data, list) else get(data, "Metrics", "Items") if isinstance(data, Mapping) else None
    rows: dict[datetime, MetricRow] = {}
    for item in items or []:
        if not isinstance(item, Mapping):
            continue
        when = parse_dt(get(item, "DateTime", "Timestamp", "Date"))
        if when is None:
            continue
        row = rows.setdefault(when, MetricRow(when, {}))
        pairs: list[tuple[str, Any]] = [(k, v) for k, v in item.items() if not isinstance(v, (list, Mapping))]
        for detail in get(item, "Details", "Metrics", "Values") or []:
            if isinstance(detail, Mapping):
                pairs.append((str(get(detail, "Type", "Name", "Label") or ""), get(detail, "Value")))
        for key, value in pairs:
            k = norm(key)
            if k in ("id", "athleteid", "datetime", "timestamp", "date", ""):
                continue
            column = _METRIC_BY_NORM.get(k)
            if column is None:
                row.unknown.add(key)
                continue
            converted = _metric_value(METRIC_COLUMNS[column], value)
            if converted is not None:
                row.values[column] = converted
    return [r for r in rows.values() if r.values]


def _metric_value(kind: str, value: Any) -> Any:
    if kind == "f":
        return num(value)
    if kind == "i":
        return as_int(value)
    return text(value, int(kind[1:]))
