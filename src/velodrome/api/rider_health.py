"""GET /api/riders/{id}/health: a rider's illness, injury, crash and equipment reports in a season,
grouped into episodes (team forms, linked by the reviewed name map).
"""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Connection, bindparam, text

from velodrome.api.deps import get_connection
from velodrome.api.rider import Relation, relation_for
from velodrome.data.health import KINDS, NEW_FORM_FIRST_DAY, Kind, Report, display_item, episodes, read_report
from velodrome.data.identity import canonical, team_roster_sql
from velodrome.data.names import USED_STATUSES, read_names
from velodrome.data.periods import Period

router = APIRouter(prefix="/api/riders", tags=["riders"])

RiderId = Annotated[int, Path(ge=1, description="Rider id (dbo.cyclists.cyclist_id)")]

# kind -> (table, its name in rider_names.csv `tables`, extra columns)
SOURCES: dict[Kind, tuple[str, str, str]] = {
    "illness": ("gs_rider_illnesses", "illnesses", "t.item, t.score, t.disrupt, NULL AS resolved"),
    "injury": ("gs_rider_injuries", "injuries", "t.item, t.score, t.disrupt, NULL AS resolved"),
    "crash": ("gs_rider_crashes", "crashes", "t.item, t.score, NULL AS disrupt, NULL AS resolved"),
    "equipment": ("gs_rider_equipments", "equipments", "t.item, NULL AS score, t.disrupt, t.resolved"),
}


class EpisodeOut(BaseModel):
    kind: Kind
    items: list[str]  # what was reported, worst first
    start: date
    end: date
    reports: int  # days reported
    peak: float | None  # highest severity, 0 none – 10 worst (illness, injury)
    disrupted: bool | None  # training disrupted on any day; None when the form didn't ask
    resolved: bool | None  # equipment only


class Cell(BaseModel):
    date: date
    kind: Kind
    severity: float | None  # highest that day
    items: list[str]
    disrupted: bool | None


class KindCount(BaseModel):
    episodes: int
    days: int  # days with a report
    days_disrupted: int


class Health(BaseModel):
    season: int
    relation: Relation
    names_used: list[str]
    names_to_review: list[str]
    counts: dict[str, KindCount]  # per kind
    days_disrupted: int  # days with any report that disrupted training
    disruption_asked_from: date  # the form asks "did it disrupt training?" from this date
    data_ends: date | None
    episodes: list[EpisodeOut]  # newest first
    cells: list[Cell]  # one per kind and day with a report, in date order


SPELLS_SQL = text(f"SELECT DISTINCT season FROM ({team_roster_sql()}) AS ct WHERE ct.cyclist_id = :id")


def _reports_sql(table: str, columns: str):
    return text(
        f"""
        SELECT t.date_ AS day, {columns}
        FROM dbo.{table} AS t
        WHERE LTRIM(RTRIM(t.rider_name)) IN :names AND t.date_ >= :start AND t.date_ < :end
        """
    ).bindparams(bindparam("names", expanding=True))


REPORTS_SQL = {kind: _reports_sql(table, cols) for kind, (table, _, cols) in SOURCES.items()}
ENDS_SQL = text("SELECT MAX(d) FROM (" + " UNION ALL ".join(f"SELECT MAX(date_) AS d FROM dbo.{t}" for t, _, _ in SOURCES.values()) + ") AS x")
FORM_TABLES = {name for _, name, _ in SOURCES.values()}


def spellings_of(rider_id: int) -> tuple[list[str], list[str]]:
    """(names used, names awaiting review), limited to spellings seen in the health forms."""
    used, review = set(), set()
    for row in read_names():
        if not row.rider_id or canonical(row.rider_id) != rider_id or not FORM_TABLES & set(row.tables.split()):
            continue
        if row.status in USED_STATUSES:
            used.add(row.name.strip())
        elif row.status == "review":
            review.add(row.name.strip())
    return sorted(used), sorted(review)


def build_cells(reports: list[Report]) -> list[Cell]:
    by_day: dict[tuple[date, str], list[Report]] = {}
    for r in reports:
        by_day.setdefault((r.day, r.kind), []).append(r)
    cells = []
    for (day, kind), rs in sorted(by_day.items(), key=lambda kv: (kv[0][0], KINDS.index(kv[0][1]))):  # type: ignore[arg-type]
        scores = [r.severity for r in rs if r.severity is not None]
        answers = [r.disrupted for r in rs if r.disrupted is not None]
        cells.append(
            Cell(
                date=day,
                kind=kind,  # type: ignore[arg-type]
                severity=max(scores) if scores else None,
                items=sorted({display_item(r.item) for r in rs}),
                disrupted=any(answers) if answers else None,
            )
        )
    return cells


def build_health(
    season: int, relation: Relation, names: tuple[list[str], list[str]], reports: list[Report], data_ends: date | None
) -> Health:
    eps = episodes(reports)
    counts = {
        kind: KindCount(
            episodes=sum(1 for e in eps if e.kind == kind),
            days=len({r.day for r in reports if r.kind == kind}),
            days_disrupted=len({r.day for r in reports if r.kind == kind and r.disrupted}),
        )
        for kind in KINDS
    }
    return Health(
        season=season,
        relation=relation,
        names_used=names[0],
        names_to_review=names[1],
        counts=counts,
        days_disrupted=len({r.day for r in reports if r.disrupted}),
        disruption_asked_from=NEW_FORM_FIRST_DAY,
        data_ends=data_ends,
        episodes=[EpisodeOut(**e.__dict__) for e in eps],
        cells=build_cells(reports),
    )


@router.get("/{rider_id}/health", response_model=Health, summary="A rider's illness, injury, crash and equipment reports")
def health(
    conn: Annotated[Connection, Depends(get_connection)],
    rider_id: RiderId,
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
) -> Health:
    return load_health(conn, rider_id, season)


def load_health(conn: Connection, rider_id: int, season: int, period: Period | None = None) -> Health:
    """The endpoint's work, also used by Compare for a window inside the season (only the reports
    dated inside the window count)."""
    rider_id = canonical(rider_id)
    team_seasons = {int(r[0]) for r in conn.execute(SPELLS_SQL, {"id": rider_id})}
    if not team_seasons:
        raise HTTPException(status_code=404, detail="No team rider with this id.")
    names = spellings_of(rider_id)
    reports: list[Report] = []
    if names[0]:
        params = {"names": names[0], **(period or Period.season(season)).sql_params()}
        for kind, sql in REPORTS_SQL.items():
            reports.extend(read_report(kind, row) for row in conn.execute(sql, params).mappings())
    data_ends = conn.execute(ENDS_SQL).scalar()
    return build_health(season, relation_for(season, team_seasons), names, reports, data_ends)
