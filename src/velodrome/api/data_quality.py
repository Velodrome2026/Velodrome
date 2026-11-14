"""GET /api/data-quality: what the data has, where it ends, and what's wrong with it.

One place for the problems found while building version 1, so they can be fixed at the source:
coverage per source and season, team-form names not matched to riders, roster gaps, riders stored
twice, rides uploaded twice, values the cleaning rules leave out, race names that lost accents.
The page only reports; it never changes data.
"""

from __future__ import annotations

import time
from collections import defaultdict
from datetime import date, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection
from velodrome.data.identity import IDS_FILE
from velodrome.data.names import read_names
from velodrome.data.rules import (
    DISTANCE_METRES_ABOVE,
    HEART_RATE_RANGE,
    MAX_AVG_POWER_W,
    MAX_ELEVATION_GAIN_M,
    MAX_INTENSITY_FACTOR,
    MAX_NORMALIZED_POWER_W,
    MAX_RIDE_HOURS,
    MAX_RIDE_TSS,
    clean_rides_cte,
)

router = APIRouter(prefix="/api", tags=["data quality"])

CACHE_SECONDS = 600  # the local database copy doesn't change while the app runs
DOUBLE_UPLOAD_MINUTES = 15
DOUBLE_UPLOAD_TIME_SHARE = 0.1  # ride times within 10% of each other
LATEST_DOUBLES = 40
FIRST_SEASON = 2015  # first season with a team roster


class Source(BaseModel):
    key: str
    label: str
    unit: str  # what is counted: "rides", "days", "rows"
    first: date | None
    last: date | None
    per_season: dict[int, int]


class NameRow(BaseModel):
    name: str
    rows: int
    tables: list[str]
    first_date: date | None
    last_date: date | None
    suggestion: str | None  # suggested rider (review), or None
    method: str | None
    note: str | None


class NameSummary(BaseModel):
    status: str
    names: int
    rows: int


class DuplicateRider(BaseModel):
    other_id: int
    rider_id: int
    name: str
    reason: str


class DoubleUpload(BaseModel):
    rider_id: int
    rider_name: str
    first_ride: int
    second_ride: int
    start: datetime
    minutes_apart: int
    hours: float
    other_hours: float
    exact: bool  # same start, time and distance


class CleaningRule(BaseModel):
    rule: str
    rows: int
    action: str  # what the app does with them


class LostAccent(BaseModel):
    name: str
    rows: int


class DataQuality(BaseModel):
    generated: datetime
    seasons: list[int]
    sources: list[Source]
    name_summary: list[NameSummary]
    names_to_review: list[NameRow]
    names_unmatched: list[NameRow]
    roster_gaps: list[NameRow]
    not_riders: list[NameRow]
    duplicate_riders: list[DuplicateRider]
    double_uploads_per_season: dict[int, int]
    double_uploads_total: int
    double_uploads_exact: int  # same start, time and distance
    double_uploads_latest: list[DoubleUpload]
    cleaning: list[CleaningRule]
    race_names_lost_accents: list[LostAccent]


# --- Coverage --------------------------------------------------------------------------------

RIDES_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte("1=1")}),
    hr AS (SELECT workout_id, MAX(hr_average) AS hr FROM dbo.workouts_hrs GROUP BY workout_id)
    SELECT YEAR(r.workout_datetime) AS season, COUNT(*) AS rides,
           SUM(CASE WHEN p.power_average > 0 THEN 1 ELSE 0 END) AS with_power,
           SUM(CASE WHEN h.hr >= {HEART_RATE_RANGE[0]} AND h.hr <= {HEART_RATE_RANGE[1]} THEN 1 ELSE 0 END) AS with_hr,
           MIN(CAST(r.workout_datetime AS date)) AS first_day, MAX(CAST(r.workout_datetime AS date)) AS last_day
    FROM rides AS r
    LEFT JOIN dbo.workouts_powers AS p ON p.workout_id = r.workout_id
    LEFT JOIN hr AS h ON h.workout_id = r.workout_id
    GROUP BY YEAR(r.workout_datetime)
    """
)

MINUTES_SQL = text(
    """
    SELECT YEAR(w.workout_datetime) AS season, COUNT(*) AS rides,
           MIN(CAST(w.workout_datetime AS date)) AS first_day, MAX(CAST(w.workout_datetime AS date)) AS last_day
    FROM (SELECT DISTINCT w_id FROM dbo.workout_details) AS d
    JOIN dbo.workouts AS w ON w.workout_id = d.w_id
    GROUP BY YEAR(w.workout_datetime)
    """
)

WELLNESS_SQL = text(
    """
    SELECT YEAR(day) AS season, COUNT(*) AS n, MIN(day) AS first_day, MAX(day) AS last_day
    FROM (SELECT DISTINCT athlete_id, CAST(date_time AS date) AS day FROM dbo.metrics) AS m
    GROUP BY YEAR(day)
    """
)

# key, label, unit, table, date column
FORMS: tuple[tuple[str, str, str, str, str], ...] = (
    ("questionnaire", "Daily questionnaire", "answers", "gs_rider_responses", "date_"),
    ("coach", "Coach ratings", "ratings", "gs_coach_responses", "date_"),
    ("illness", "Illness reports", "reports", "gs_rider_illnesses", "date_"),
    ("injury", "Injury reports", "reports", "gs_rider_injuries", "date_"),
    ("crash", "Crash reports", "reports", "gs_rider_crashes", "date_"),
    ("equipment", "Equipment reports", "reports", "gs_rider_equipments", "date_"),
    ("race", "Race results", "results", "gs_race_results", "date_"),
    ("lab", "Lab tests (body composition)", "tests", "gs_rider_weights", "date_of_test"),
)


def _form_sql(table: str, column: str):
    return text(
        f"SELECT YEAR({column}) AS season, COUNT(*) AS n, MIN({column}) AS first_day, MAX({column}) AS last_day "
        f"FROM dbo.{table} GROUP BY YEAR({column})"
    )


def _source(key: str, label: str, unit: str, rows: list[Any], count: str) -> Source:
    per = {int(r["season"]): int(r[count]) for r in rows if r["season"] is not None and r[count]}
    firsts = [r["first_day"] for r in rows if r["first_day"]]
    lasts = [r["last_day"] for r in rows if r["last_day"]]
    return Source(key=key, label=label, unit=unit, first=min(firsts) if firsts else None, last=max(lasts) if lasts else None, per_season=per)


def coverage(conn: Connection) -> list[Source]:
    rides = list(conn.execute(RIDES_SQL).mappings())
    sources = [
        _source("rides", "Rides (TrainingPeaks)", "rides", rides, "rides"),
        _source("power", "Rides with power", "rides", rides, "with_power"),
        _source("heart_rate", "Rides with heart rate (summary)", "rides", rides, "with_hr"),
        _source("minutes", "Rides with minute data (GPS, streams)", "rides", list(conn.execute(MINUTES_SQL).mappings()), "rides"),
        _source("wellness", "Wellness (device readings)", "rider-days", list(conn.execute(WELLNESS_SQL).mappings()), "n"),
    ]
    for key, label, unit, table, column in FORMS:
        sources.append(_source(key, label, unit, list(conn.execute(_form_sql(table, column)).mappings()), "n"))
    return sources


# --- Rides uploaded twice ----------------------------------------------------------------------

# Each ride against the same rider's previous ride (by start): fast, and catches every close pair.
DOUBLES_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte("1=1")}),
    seq AS (
        SELECT r.cyclist_id, r.workout_id, r.workout_datetime, r.hours, r.distance_km,
               LAG(r.workout_id) OVER (PARTITION BY r.cyclist_id ORDER BY r.workout_datetime, r.workout_id) AS prev_id,
               LAG(r.workout_datetime) OVER (PARTITION BY r.cyclist_id ORDER BY r.workout_datetime, r.workout_id) AS prev_start,
               LAG(r.hours) OVER (PARTITION BY r.cyclist_id ORDER BY r.workout_datetime, r.workout_id) AS prev_hours,
               LAG(r.distance_km) OVER (PARTITION BY r.cyclist_id ORDER BY r.workout_datetime, r.workout_id) AS prev_km
        FROM rides AS r
    )
    SELECT s.cyclist_id, c.full_name, s.prev_id, s.workout_id, s.prev_start, s.workout_datetime,
           s.prev_hours, s.hours, s.prev_km, s.distance_km
    FROM seq AS s JOIN dbo.cyclists AS c ON c.cyclist_id = s.cyclist_id
    WHERE s.prev_id IS NOT NULL AND s.hours IS NOT NULL AND s.prev_hours IS NOT NULL
      AND DATEDIFF(minute, s.prev_start, s.workout_datetime) <= {DOUBLE_UPLOAD_MINUTES}
      AND ABS(s.hours - s.prev_hours) <= {DOUBLE_UPLOAD_TIME_SHARE} * (s.hours + s.prev_hours) / 2
    """
)


def double_uploads(conn: Connection) -> tuple[dict[int, int], list[DoubleUpload]]:
    pairs = []
    for r in conn.execute(DOUBLES_SQL).mappings():
        minutes = int((r["workout_datetime"] - r["prev_start"]).total_seconds() // 60)
        exact = minutes == 0 and r["hours"] == r["prev_hours"] and r["distance_km"] == r["prev_km"]
        pairs.append(
            DoubleUpload(
                rider_id=int(r["cyclist_id"]),
                rider_name=" ".join(str(r["full_name"]).split()),
                first_ride=int(r["prev_id"]),
                second_ride=int(r["workout_id"]),
                start=r["prev_start"],
                minutes_apart=minutes,
                hours=round(float(r["prev_hours"]), 2),
                other_hours=round(float(r["hours"]), 2),
                exact=exact,
            )
        )
    per: dict[int, int] = defaultdict(int)
    for p in pairs:
        per[p.start.year] += 1
    pairs.sort(key=lambda p: p.start, reverse=True)
    return dict(sorted(per.items())), pairs


# --- Values the cleaning rules leave out ------------------------------------------------------

CLEANING_SQL = text(
    f"""
    SELECT COUNT(*) AS total,
           COUNT(*) - COUNT(DISTINCT workout_tp_id) AS copies,
           SUM(CASE WHEN total_time > {MAX_RIDE_HOURS} THEN 1 ELSE 0 END) AS long_time,
           SUM(CASE WHEN tss_actual > {MAX_RIDE_TSS} THEN 1 ELSE 0 END) AS high_tss,
           SUM(CASE WHEN elevation_gain > {MAX_ELEVATION_GAIN_M} OR elevation_gain < 0 THEN 1 ELSE 0 END) AS bad_climb,
           SUM(CASE WHEN [IF] > {MAX_INTENSITY_FACTOR} THEN 1 ELSE 0 END) AS high_if,
           SUM(CASE WHEN distance > {DISTANCE_METRES_ABOVE} THEN 1 ELSE 0 END) AS metres
    FROM dbo.workouts
    """
)
PLANS_SQL = text(
    """
    SELECT COUNT(*) FROM dbo.workouts AS w
    WHERE (w.total_time IS NULL OR w.total_time <= 0)  -- NOT (NULL > 0) would skip empty times
      AND NOT EXISTS (SELECT 1 FROM dbo.workouts_powers AS p WHERE p.workout_id = w.workout_id AND p.power_average > 0)
      AND NOT EXISTS (SELECT 1 FROM dbo.workout_details AS d WHERE d.w_id = w.workout_id)
    """
)
POWER_SQL = text(
    f"""
    SELECT SUM(CASE WHEN power_average > {MAX_AVG_POWER_W} THEN 1 ELSE 0 END) AS high_avg,
           SUM(CASE WHEN normalized_power > {MAX_NORMALIZED_POWER_W} THEN 1 ELSE 0 END) AS high_np,
           SUM(CASE WHEN power_average < 0 THEN 1 ELSE 0 END) AS negative
    FROM dbo.workouts_powers
    """
)
HR_SQL = text(
    f"""
    SELECT SUM(CASE WHEN hr_average > 0 AND (hr_average < {HEART_RATE_RANGE[0]} OR hr_average > {HEART_RATE_RANGE[1]}) THEN 1 ELSE 0 END) AS bad_hr,
           COUNT(*) - COUNT(DISTINCT workout_id) AS hr_copies
    FROM dbo.workouts_hrs
    """
)


def cleaning(conn: Connection) -> list[CleaningRule]:
    w = conn.execute(CLEANING_SQL).mappings().one()
    plans = int(conn.execute(PLANS_SQL).scalar() or 0)
    p = conn.execute(POWER_SQL).mappings().one()
    h = conn.execute(HR_SQL).mappings().one()
    low, high = HEART_RATE_RANGE
    return [
        CleaningRule(rule="Same TrainingPeaks ride stored more than once", rows=int(w["copies"] or 0), action="First copy kept"),
        CleaningRule(rule="Planned workouts never ridden (no time, power or minute data)", rows=plans, action="Not counted as rides"),
        CleaningRule(rule=f"Ride time over {MAX_RIDE_HOURS} h", rows=int(w["long_time"] or 0), action="Time shown as –"),
        CleaningRule(rule=f"TSS over {MAX_RIDE_TSS:,}", rows=int(w["high_tss"] or 0), action="TSS shown as –; training load estimates it from time"),
        CleaningRule(rule=f"Climbing below 0 or over {MAX_ELEVATION_GAIN_M:,} m", rows=int(w["bad_climb"] or 0), action="Climbing shown as –"),
        CleaningRule(rule=f"Intensity factor over {MAX_INTENSITY_FACTOR}", rows=int(w["high_if"] or 0), action="IF shown as –"),
        CleaningRule(rule="Distance stored in metres instead of km", rows=int(w["metres"] or 0), action="Converted to km"),
        CleaningRule(rule=f"Average power over {MAX_AVG_POWER_W} W or below 0", rows=int((p["high_avg"] or 0) + (p["negative"] or 0)), action="Power shown as –"),
        CleaningRule(rule=f"Normalized power over {MAX_NORMALIZED_POWER_W} W", rows=int(p["high_np"] or 0), action="NP shown as –"),
        CleaningRule(rule=f"Average heart rate outside {low}–{high} bpm", rows=int(h["bad_hr"] or 0), action="Heart rate shown as –"),
        CleaningRule(rule="Heart-rate summary stored more than once for a ride", rows=int(h["hr_copies"] or 0), action="One value used"),
    ]


# --- Names (from the reviewed files) -----------------------------------------------------------

ACCENTS_SQL = text(
    "SELECT race, COUNT(*) AS n FROM dbo.gs_race_results WHERE race LIKE '%?%' GROUP BY race"
)


def _date(value: str) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


def _name_row(r) -> NameRow:
    return NameRow(
        name=r.name.strip(),
        rows=int(r.rows or 0),
        tables=r.tables.split(),
        first_date=_date(r.first_date),
        last_date=_date(r.last_date),
        suggestion=r.rider_name or None,
        method=r.method or None,
        note=r.note or None,
    )


def names() -> dict[str, Any]:
    rows = read_names()
    by_status: dict[str, list] = defaultdict(list)
    for r in rows:
        by_status[r.status or "no_match"].append(r)
    order = ("auto", "confirmed", "review", "not_a_rider", "no_match")
    summary = [
        NameSummary(status=s, names=len(by_status.get(s, [])), rows=sum(int(r.rows or 0) for r in by_status.get(s, [])))
        for s in order
    ]
    review = [r for r in by_status.get("review", []) if r.method != "not on our roster"]
    gaps = [r for r in by_status.get("review", []) if r.method == "not on our roster"]
    biggest = lambda rs: sorted((_name_row(r) for r in rs), key=lambda n: (-n.rows, n.name))  # noqa: E731
    return {
        "name_summary": summary,
        "names_to_review": biggest(review),
        "names_unmatched": biggest(by_status.get("no_match", [])),
        "roster_gaps": biggest(gaps),
        "not_riders": biggest(by_status.get("not_a_rider", [])),
    }


def duplicate_riders() -> list[DuplicateRider]:
    import csv

    if not IDS_FILE.exists():
        return []
    with IDS_FILE.open(newline="", encoding="utf-8") as f:
        return [
            DuplicateRider(other_id=int(r["other_id"]), rider_id=int(r["rider_id"]), name=r.get("name", ""), reason=r.get("reason", ""))
            for r in csv.DictReader(f)
            if r.get("other_id") and r.get("rider_id")
        ]


_cache: tuple[float, DataQuality] | None = None


def build(conn: Connection) -> DataQuality:
    sources = coverage(conn)
    per_double, doubles = double_uploads(conn)
    accents = sorted(
        (LostAccent(name=" ".join(str(r["race"]).split()), rows=int(r["n"])) for r in conn.execute(ACCENTS_SQL).mappings()),
        key=lambda a: (-a.rows, a.name),
    )
    latest = max((s.last.year for s in sources if s.last), default=date.today().year)
    return DataQuality(
        generated=datetime.now(),
        seasons=list(range(FIRST_SEASON, latest + 1)),
        sources=sources,
        **names(),
        duplicate_riders=duplicate_riders(),
        double_uploads_per_season=per_double,
        double_uploads_total=len(doubles),
        double_uploads_exact=sum(1 for d in doubles if d.exact),
        double_uploads_latest=doubles[:LATEST_DOUBLES],
        cleaning=cleaning(conn),
        race_names_lost_accents=accents,
    )


@router.get("/data-quality", response_model=DataQuality, summary="Coverage and known problems in the data")
def data_quality(conn: Annotated[Connection, Depends(get_connection)]) -> DataQuality:
    global _cache
    if _cache and time.monotonic() - _cache[0] < CACHE_SECONDS:
        return _cache[1]
    result = build(conn)
    _cache = (time.monotonic(), result)
    return result
