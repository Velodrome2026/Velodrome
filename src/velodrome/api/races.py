"""Race results from the team form:

- GET /api/races?season=&team=      the season's races (editions) with the team's best results
- GET /api/races/{season}/{slug}    one race: every rider's result per day, ratings and race power
- GET /api/riders/{id}/races?season= one rider's race days
"""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Connection, bindparam, text

from velodrome.api.deps import get_connection
from velodrome.data.identity import canonical, team_roster_sql
from velodrome.data.names import name_map, read_names
from velodrome.data.races import clean_result, ds_score, self_score
from velodrome.data.seasons import SEASON_ROSTER_SQL, season_roles
from velodrome.teams import TeamRole

router = APIRouter(prefix="/api", tags=["races"])

Season = Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")]


class BestPower(BaseModel):
    seconds: int
    watts: int | None
    wkg: float | None


class Result(BaseModel):
    date: date
    race: str
    slug: str
    stage: str | None  # "Stage 12 (ITT)", "Prologue"; None for a one-day race
    stage_number: int | None
    race_class: str | None
    rider_id: int | None  # None: the typed name isn't matched to a rider yet
    rider_name: str
    status: str | None  # F, DNF, DNS, OTL
    rank: int | None
    gap_s: int | None
    uci_points: int
    gc_rank: int | None
    gc_gap_s: int | None
    gc_uci_points: int
    ds_fitness: float | None
    ds_race_iq: float | None
    ds_health: float | None
    ds_attitude: float | None
    ds_score: float | None  # average of the DS ratings given, 0–5
    ds_expectations: str | None  # Below, Met, Above
    self_fitness: float | None
    self_performance: float | None
    self_plan_execution: float | None
    self_score: float | None
    duration_s: int | None
    distance_km: float | None
    climbing_m: int | None
    avg_power: int | None
    normalized_power: int | None
    intensity_factor: float | None
    tss: int | None
    kj: int | None
    temp_avg: float | None
    mass_kg: float | None
    best: list[BestPower]


class Highlight(BaseModel):
    rank: int
    rider_name: str
    rider_id: int | None
    stage: str | None


class RaceSummary(BaseModel):
    slug: str
    name: str
    race_class: str | None
    start: date
    end: date
    stage_race: bool
    days: int  # race days entered
    riders: int
    best: Highlight | None  # the team's best placing
    wins: int
    podiums: int
    uci_points: int
    expectations: dict[str, int]  # Below / Met / Above


class SeasonTotals(BaseModel):
    races: int
    race_days: int
    rider_days: int
    wins: int
    podiums: int
    uci_points: int
    expectations: dict[str, int]
    unmatched_rows: int  # results under names not matched to a rider
    without_team_rows: int  # results left out because a team is chosen and they have none; 0 for both teams


class RaceList(BaseModel):
    season: int
    seasons: list[int]
    data_ends: date | None
    totals: SeasonTotals
    races: list[RaceSummary]  # by start date, newest first


class RaceDetail(BaseModel):
    season: int
    slug: str
    name: str
    race_class: str | None
    start: date
    end: date
    stage_race: bool
    results: list[Result]  # by date, then placing


class RiderRaces(BaseModel):
    season: int
    rider_id: int
    results: list[Result]  # newest first


RESULTS_SQL = text("SELECT r.*, r.date_ AS day FROM dbo.gs_race_results AS r WHERE r.date_ >= :start AND r.date_ < :end")
SEASONS_SQL = text("SELECT YEAR(date_) AS season, COUNT(*) AS n FROM dbo.gs_race_results GROUP BY YEAR(date_) ORDER BY season DESC")
MIN_ROWS_FOR_DEFAULT = 100  # open on the latest season with this many results (2025 holds only Jan–Feb)
ENDS_SQL = text("SELECT MAX(date_) FROM dbo.gs_race_results")
NAMES_SQL = text("SELECT cyclist_id, full_name FROM dbo.cyclists WHERE cyclist_id IN :ids").bindparams(
    bindparam("ids", expanding=True)
)
ROSTER_SQL = text(SEASON_ROSTER_SQL)
SPELLS_SQL = text(f"SELECT DISTINCT season FROM ({team_roster_sql()}) AS ct WHERE ct.cyclist_id = :id")


def _season_params(season: int) -> dict[str, Any]:
    return {"start": datetime(season, 1, 1), "end": datetime(season + 1, 1, 1)}


def load_results(conn: Connection, season: int) -> list[Result]:
    """Every result in the season, riders resolved through the name map."""
    names = name_map()
    # Other teams typed into the rider field (e.g. a TTT result): not our riders' results.
    not_riders = {r.name.strip() for r in read_names() if r.status == "not_a_rider"}
    rows = [clean_result(r) for r in conn.execute(RESULTS_SQL, _season_params(season)).mappings()]
    rows = [r for r in rows if r["name"] not in not_riders]
    ids = sorted({canonical(names[r["name"]]) for r in rows if r["name"] in names})
    full = (
        {int(r[0]): " ".join(str(r[1]).split()) for r in conn.execute(NAMES_SQL, {"ids": ids})} if ids else {}
    )
    out = []
    for r in rows:
        rider_id = canonical(names[r["name"]]) if r["name"] in names else None
        out.append(
            Result(
                **{k: v for k, v in r.items() if k != "name"},
                rider_id=rider_id,
                rider_name=full.get(rider_id, r["name"]) if rider_id else r["name"],
                ds_score=ds_score(r),
                self_score=self_score(r),
            )
        )
    return out


def _expectations(results: list[Result]) -> dict[str, int]:
    counts = Counter(r.ds_expectations for r in results if r.ds_expectations)
    return {k: counts.get(k, 0) for k in ("Below", "Met", "Above")}


def summarise(slug: str, results: list[Result]) -> RaceSummary:
    placed = [r for r in results if r.rank]
    top = min(placed, key=lambda r: (r.rank, r.date)) if placed else None
    return RaceSummary(
        slug=slug,
        name=results[0].race,
        race_class=results[0].race_class,
        start=min(r.date for r in results),
        end=max(r.date for r in results),
        stage_race=any(r.stage for r in results),
        days=len({r.date for r in results}),
        riders=len({r.rider_id or r.rider_name for r in results}),
        best=Highlight(rank=top.rank, rider_name=top.rider_name, rider_id=top.rider_id, stage=top.stage) if top and top.rank else None,
        wins=sum(1 for r in placed if r.rank == 1),
        podiums=sum(1 for r in placed if r.rank and r.rank <= 3),
        uci_points=sum(r.uci_points + r.gc_uci_points for r in results),
        expectations=_expectations(results),
    )


def of_team(results: list[Result], roles: dict[int, TeamRole], team: TeamRole) -> list[Result]:
    """Results of the riders on `team` that season (`roles`: rider id to team, from the roster).

    A result under a name not matched to a rider has no team, so it is left out, as is a result of a
    rider who was not on the roster that season.
    """
    return [r for r in results if r.rider_id is not None and roles.get(r.rider_id) == team]


def build_race_list(
    season: int, seasons: list[int], data_ends: date | None, results: list[Result], without_team_rows: int = 0
) -> RaceList:
    """`without_team_rows`: how many results a team filter dropped because they have no team."""
    by_slug: dict[str, list[Result]] = {}
    for r in results:
        by_slug.setdefault(r.slug, []).append(r)
    races = sorted((summarise(s, rs) for s, rs in by_slug.items()), key=lambda x: (x.start, x.name), reverse=True)
    return RaceList(
        season=season,
        seasons=seasons,
        data_ends=data_ends,
        totals=SeasonTotals(
            races=len(races),
            race_days=len({(r.slug, r.date) for r in results}),
            rider_days=len(results),
            wins=sum(x.wins for x in races),
            podiums=sum(x.podiums for x in races),
            uci_points=sum(x.uci_points for x in races),
            expectations=_expectations(results),
            unmatched_rows=sum(1 for r in results if r.rider_id is None),
            without_team_rows=without_team_rows,
        ),
        races=races,
    )


def _order(r: Result) -> tuple:
    return (r.date, r.rank is None, r.rank or 0, r.rider_name)


@router.get("/races", response_model=RaceList, summary="The season's races with the team's results")
def races(
    conn: Annotated[Connection, Depends(get_connection)],
    season: Season | None = None,
    team: Annotated[TeamRole | None, Query(description="Only this team's riders; leave out for both teams")] = None,
) -> RaceList:
    counts = [(int(r[0]), int(r[1])) for r in conn.execute(SEASONS_SQL)]
    seasons = [s for s, _ in counts]
    if season is None:
        season = next((s for s, n in counts if n >= MIN_ROWS_FOR_DEFAULT), seasons[0] if seasons else date.today().year)
    results = load_results(conn, season)
    without_team = 0
    if team is not None:
        roles = season_roles(conn.execute(ROSTER_SQL, {"season": season}).mappings())
        without_team = sum(1 for r in results if r.rider_id not in roles)
        results = of_team(results, roles, team)
    return build_race_list(season, seasons, conn.execute(ENDS_SQL).scalar(), results, without_team)


@router.get("/races/{season}/{slug}", response_model=RaceDetail, summary="One race: every rider's results")
def race(
    conn: Annotated[Connection, Depends(get_connection)],
    season: Annotated[int, Path(ge=1990, le=2100)],
    slug: Annotated[str, Path(max_length=200, pattern=r"^[a-z0-9-]+$")],
) -> RaceDetail:
    results = sorted((r for r in load_results(conn, season) if r.slug == slug), key=_order)
    if not results:
        raise HTTPException(status_code=404, detail="No results for this race in this season.")
    s = summarise(slug, results)
    return RaceDetail(
        season=season, slug=slug, name=s.name, race_class=s.race_class, start=s.start, end=s.end,
        stage_race=s.stage_race, results=results,
    )  # fmt: skip


@router.get("/riders/{rider_id}/races", response_model=RiderRaces, summary="A rider's race days in a season")
def rider_races(
    conn: Annotated[Connection, Depends(get_connection)],
    rider_id: Annotated[int, Path(ge=1)],
    season: Season,
) -> RiderRaces:
    rider_id = canonical(rider_id)
    if not list(conn.execute(SPELLS_SQL, {"id": rider_id})):
        raise HTTPException(status_code=404, detail="No team rider with this id.")
    results = [r for r in load_results(conn, season) if r.rider_id == rider_id]
    results.sort(key=lambda r: (r.date, r.race), reverse=True)
    return RiderRaces(season=season, rider_id=rider_id, results=results)
