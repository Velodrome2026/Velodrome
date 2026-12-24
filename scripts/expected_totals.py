"""The totals the charts must show, worked out straight from the database: python scripts/expected_totals.py

For the acceptance checklist (docs/acceptance-checklist.md). Read-only. It reads plain rows and does the sums in
Python on purpose, sharing no code with the app's queries, so that a mistake there can't hide here.
Without options it uses the checklist's riders and periods; --riders, --start and --end choose others.

The output is rider data: keep it on your computer, out of git, issues and chats.
"""

from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping
from datetime import date, datetime, time, timedelta
from statistics import fmean

from sqlalchemy import Connection, bindparam, text
from sqlalchemy.exc import SQLAlchemyError

from velodrome.data.names import name_map
from velodrome.db import ConfigError, get_engine

Row = Mapping[str, object]

# cyclist_id. A sprinter who joined for 2024; a rider with many weigh-ins; a rider with only an old weigh-in.
RIDERS = (4935, 22630, 2581)
PERIODS = (
    ("Spring 2024, with a ride on the last day", date(2024, 3, 1), date(2024, 5, 31)),
    ("Across New Year", date(2023, 12, 25), date(2024, 1, 7)),
    ("Spring 2023: metres become kilometres, rides stored twice", date(2023, 3, 1), date(2023, 6, 30)),
)

# The cleaning rules of the velodrome-data skill, written out again here.
MAX_HOURS = 12
MAX_TSS = 1000
MAX_CLIMB_M = 8000
METRES_ABOVE = 1000  # no ride is longer than 1,000 km, so a larger distance is in metres
MAX_WATTS = {"5 s": 2100, "1 min": 1050, "5 min": 670, "20 min": 560}
TEMPERATURE_RANGE_C = (-20, 50)
WEIGHT_RANGE_KG = (45, 100)
POWER_COLUMNS = {
    "5 s": "power_5_seconds", "1 min": "power_1_minute", "5 min": "power_5_minutes", "20 min": "power_20_minutes",
}

RIDES_SQL = text("""
SELECT w.cyclist_id, w.workout_id, w.workout_tp_id, w.workout_datetime, w.total_time, w.distance, w.elevation_gain,
       w.tss_actual, w.temp_avg, p.power_average, p.power_5_seconds, p.power_1_minute, p.power_5_minutes,
       p.power_20_minutes,
       (SELECT COUNT(*) FROM dbo.workout_details AS d WHERE d.w_id = w.workout_id) AS minutes,
       (SELECT COUNT(*) FROM dbo.workout_details AS d WHERE d.w_id = w.workout_id
            AND d.position_lat <> 0 AND d.position_long <> 0) AS gps_minutes
FROM dbo.workouts AS w
LEFT JOIN dbo.workouts_powers AS p ON p.workout_id = w.workout_id
WHERE w.cyclist_id IN :riders
  AND (w.workout_datetime >= :start AND w.workout_datetime < :after_end
       -- Copies of these rides can be on another day.
       OR w.workout_tp_id IN (SELECT i.workout_tp_id FROM dbo.workouts AS i WHERE i.cyclist_id IN :riders
                                 AND i.workout_datetime >= :start AND i.workout_datetime < :after_end))
ORDER BY w.workout_id
""").bindparams(bindparam("riders", expanding=True))

WEIGHTS_SQL = text("""
SELECT m.athlete_id AS cyclist_id, m.date_time, m.weight_in_kilograms AS kg
FROM dbo.metrics AS m
WHERE m.athlete_id IN :riders AND m.weight_in_kilograms IS NOT NULL
ORDER BY m.date_time
""").bindparams(bindparam("riders", expanding=True))

PROFILE_SQL = text(
    "SELECT c.cyclist_id, c.pcs_weight AS kg FROM dbo.cyclists AS c WHERE c.cyclist_id IN :riders"
).bindparams(bindparam("riders", expanding=True))

ANSWERS_SQL = text("""
SELECT r.rider_name, r.date_, r.sleep_hours FROM dbo.gs_rider_responses AS r
WHERE r.date_ >= :start AND r.date_ < :after_end
""")


def real_rides(rows: Iterable[Row]) -> tuple[list[dict], int]:
    """The rides that count, and how many extra copies were left out.

    A planned workout that was never ridden has no time, no power and no minute data, and is not a ride.
    Of a ride stored twice, the copy with a time counts, then the one with power, then the first.
    """
    copies_of: dict[object, list[Row]] = defaultdict(list)
    for row in rows:
        if (row["total_time"] or 0) > 0 or (row["power_average"] or 0) > 0 or row["minutes"]:
            ride = row["workout_tp_id"] if row["workout_tp_id"] is not None else ("no id", row["workout_id"])
            copies_of[ride].append(row)

    def worst_last(row: Row) -> tuple[bool, bool, int]:
        return not (row["total_time"] or 0) > 0, not (row["power_average"] or 0) > 0, row["workout_id"]

    kept = [dict(min(copies, key=worst_last)) for copies in copies_of.values()]
    return kept, sum(len(copies) - 1 for copies in copies_of.values())


def distance_km(value: float | None) -> float | None:
    if not value or value < 0:
        return None
    return value / 1000 if value > METRES_ABOVE else value


def in_range(value: float | None, highest: float, zero_counts: bool = False) -> float | None:
    if value is None or value > highest or value < 0 or (value == 0 and not zero_counts):
        return None
    return float(value)


def by_day(
    rides: Iterable[Row], values: Iterable[float | None], combine: Callable[[list[float]], float] = sum
) -> dict[date, float]:
    """One value per day, for days that have one: the rides' sum, or another way to combine them."""
    days: dict[date, list[float]] = defaultdict(list)
    for ride, value in zip(rides, values, strict=True):
        if value is not None:
            days[ride["workout_datetime"].date()].append(value)
    return {day: combine(found) for day, found in days.items()}


def weekly_mean(days: Mapping[date, float]) -> dict[date, float]:
    """Mean of the days with a value, per week. A week is named by its Monday."""
    weeks: dict[date, list[float]] = defaultdict(list)
    for day, value in sorted(days.items()):
        weeks[day - timedelta(days=day.weekday())].append(value)
    return {monday: fmean(values) for monday, values in weeks.items()}


def weight_at(
    ride: datetime, weigh_ins: list[tuple[datetime, float]], profile: float | None
) -> tuple[float | None, str]:
    """The old system's rule: mean of the last three weigh-ins in the four weeks before the ride, else the latest
    one before it, else the ProCyclingStats profile."""
    low, high = WEIGHT_RANGE_KG
    before = [(at, kg) for at, kg in weigh_ins if at <= ride and low <= kg <= high]
    recent = [kg for at, kg in before if at >= ride - timedelta(weeks=4)][-3:]
    if recent:
        return fmean(recent), "weigh-ins"
    if before:
        return before[-1][1], "older weigh-in"
    return (float(profile), "profile") if profile and low <= profile <= high else (None, "none")


def rider_class(best_w: Mapping[str, float], best_wkg: Mapping[str, float]) -> str:
    """The old system's limits (Feature Review, page 17). Passing none of them, also without power data: Domestique."""
    passed = [
        name
        for name, bests, duration, limit in (
            ("Sprinter", best_w, "5 s", 1344),
            ("Puncher", best_wkg, "5 min", 7.34),
            ("Climber", best_wkg, "20 min", 6.29),
            ("Time trialist", best_w, "20 min", 425),
        )
        if bests.get(duration, 0) > limit
    ]
    return f"All-Rounder ({', '.join(passed)})" if len(passed) > 1 else (passed or ["Domestique"])[0]


def rider_report(rides: list[dict], weigh_ins: list[tuple[datetime, float]], profile: float | None) -> list[str]:
    lines = [f"Days with a ride        {len({r['workout_datetime'].date() for r in rides})}"]
    measures = (
        ("Distance (km)", [distance_km(r["distance"]) for r in rides]),
        ("Climb (m)", [in_range(r["elevation_gain"], MAX_CLIMB_M, zero_counts=True) for r in rides]),
        ("TSS", [in_range(r["tss_actual"], MAX_TSS) for r in rides]),
        ("Hours", [in_range(r["total_time"], MAX_HOURS) for r in rides]),
    )
    for label, values in measures:
        days = by_day(rides, values)
        if not days:
            lines.append(f"{label:<23} no data")
            continue
        top = max(days, key=days.__getitem__)
        ride = max(v for v in values if v is not None)
        lines.append(
            f"{label:<23} total {sum(days.values()):>10.1f}   highest day {days[top]:>8.1f} on {top}"
            f"   highest ride {ride:>8.1f}"
        )
    coldest, hottest = TEMPERATURE_RANGE_C
    temperatures = [t for r in rides if (t := r["temp_avg"]) is not None and coldest <= t <= hottest]
    if temperatures:
        low, high = min(temperatures), max(temperatures)
        lines.append(f"Ride temperature (C)    lowest ride {low:.1f}, highest ride {high:.1f}")
    best_w: dict[str, float] = {}
    best_wkg: dict[str, float] = {}
    for label, column in POWER_COLUMNS.items():
        watts = [(in_range(r[column], MAX_WATTS[label]), r) for r in rides]
        watts = [(w, r) for w, r in watts if w is not None]
        if not watts:
            lines.append(f"Best {label:<18} no data")
            continue
        best, ride = max(watts, key=lambda pair: pair[0])
        best_w[label] = best
        line = f"Best {label:<18} {best:.0f} W on {ride['workout_datetime'].date()}"
        relative = []
        for value, r in watts:
            kg, source = weight_at(r["workout_datetime"], weigh_ins, profile)
            if kg:
                relative.append((value / kg, r["workout_datetime"].date(), source))
        if relative:
            best_wkg[label], day, source = max(relative)
            line += f";  {best_wkg[label]:.2f} W/kg on {day} ({source})"
        lines.append(line)
    lines.append(f"Class                   {rider_class(best_w, best_wkg) if rides else 'none (no rides)'}")
    return lines


def print_period(conn: Connection, title: str, start: date, end: date, riders: list[int]) -> None:
    dates = {"start": datetime.combine(start, time()), "after_end": datetime.combine(end + timedelta(days=1), time())}
    rows = [dict(r) for r in conn.execute(RIDES_SQL, {"riders": riders, **dates}).mappings()]
    weigh_ins, profiles = defaultdict(list), {}
    for r in conn.execute(WEIGHTS_SQL, {"riders": riders}).mappings():
        weigh_ins[r["cyclist_id"]].append((r["date_time"], float(r["kg"])))
    for r in conn.execute(PROFILE_SQL, {"riders": riders}).mappings():
        profiles[r["cyclist_id"]] = r["kg"]
    names, sleep = name_map(), defaultdict(list)
    for r in conn.execute(ANSWERS_SQL, dates).mappings():
        if r["sleep_hours"]:  # 0 = not filled in
            sleep[names.get(r["rider_name"])].append(float(r["sleep_hours"]))

    print(f"\n=== {title}: {start} to {end}, both days included")
    for rider in riders:
        rides, copies = real_rides(r for r in rows if r["cyclist_id"] == rider)
        rides = [r for r in rides if start <= r["workout_datetime"].date() <= end]
        without_power = sum(not (r["power_20_minutes"] or 0) > 0 for r in rides)
        last_day = [r for r in rides if r["workout_datetime"].date() == end]
        print(f"\nRider {rider}: {len(rides)} rides ({without_power} without power, {len(last_day)} on the last day, "
              f"{copies} extra copies left out)")
        print(f"  Rides with GPS          {sum(r['gps_minutes'] > 0 for r in rides)}, "
              f"{sum(r['gps_minutes'] > 0 for r in last_day)} of them on the last day")
        for line in rider_report(rides, weigh_ins[rider], profiles.get(rider)):
            print(f"  {line}")
        # As the old chart: the mean of a day's rides first, then the mean of the week's days.
        weeks = weekly_mean(by_day(rides, [in_range(r["tss_actual"], MAX_TSS) for r in rides], fmean))
        print("  TSS weekly average      " + ", ".join(f"{monday}: {value:.1f}" for monday, value in weeks.items()))
        if sleep[rider]:
            print(f"  Sleep hours             {len(sleep[rider])} answers, average {fmean(sleep[rider]):.2f}")
        else:
            print("  Sleep hours             no answers")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--riders", type=int, nargs="+", default=list(RIDERS), metavar="ID", help="cyclist_id")
    parser.add_argument("--start", type=date.fromisoformat, help="first day, YYYY-MM-DD")
    parser.add_argument("--end", type=date.fromisoformat, help="last day, included")
    args = parser.parse_args(argv)
    if (args.start is None) != (args.end is None) or (args.start and args.start > args.end):
        parser.error("give both --start and --end, in that order")
    periods = [("Chosen period", args.start, args.end)] if args.start else PERIODS
    try:
        with get_engine().connect() as conn:
            for title, start, end in periods:
                print_period(conn, title, start, end, args.riders)
            conn.rollback()
    except ConfigError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except SQLAlchemyError as exc:
        print(f"Database error: {' '.join(str(getattr(exc, 'orig', None) or exc).split())[:300]}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
