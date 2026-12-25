"""/api/pins, /api/views, /api/graphs: what a user saves.

Always the signed-in user's own items: no request carries a user id. An item that doesn't exist and an item
of another user both answer 404.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path
from pydantic import AfterValidator, BaseModel, Field, model_validator
from sqlalchemy import Connection

from velodrome.accounts import saved_items as store
from velodrome.accounts.saved_items import GRAPHS, VIEWS, NameTakenError
from velodrome.api.contract import ErrorBody, MetricKey, RiderId, Summary
from velodrome.api.deps import CurrentUser, ReadConnection, Transaction
from velodrome.data.metrics import METRICS

router = APIRouter(prefix="/api", tags=["saved items"])

NOT_FOUND = {404: {"model": ErrorBody, "description": "The user has no such item"}}
NAME_TAKEN = {409: {"model": ErrorBody, "description": "The user already has an item with this name"}}


def _fits_the_column(name: str) -> str:
    """nvarchar(100) counts UTF-16 units, and an emoji takes two."""
    if len(name.encode("utf-16-le")) > 200:
        raise ValueError("the name is too long")
    return name


Name = Annotated[
    str, Field(min_length=1, max_length=100, pattern=r"^\S(.*\S)?$"), AfterValidator(_fits_the_column)
]
ItemId = Annotated[int, Path(ge=1, le=2**31 - 1)]  # the id columns are int
ChartGranularity = Literal["day", "week", "month", "year"]

# --- Models: views

# The ready-made charts, in the order of the old app. Saved views store these ids, so never rename one.
BasicChart = Literal[
    "trainings-total", "average-ride-temperature", "climb-trend", "distance-trend", "tss-weekly-average",
    "best-powers", "power-5s", "power-1min", "power-5min", "power-20min", "peak-power",
    "sleep-hours", "sleep-quality", "fatigue-sleep-more", "fatigue-activity-desire", "fatigue-level-today",
    "mood-feeling", "mood-train-satisfaction", "stress-levels", "travel-hours", "peak-power-per-cyclist",
]


class ChartRef(BaseModel):
    """A ready-made chart or one of the user's graphs: exactly one of the two."""

    basic: BasicChart | None = None
    graph_id: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def _exactly_one(self) -> ChartRef:
        if (self.basic is None) == (self.graph_id is None):
            raise ValueError("give either basic or graph_id")
        return self


class ViewInput(BaseModel):
    name: Name
    shown: list[ChartRef]  # charts on the page, in order
    available: list[ChartRef]  # charts with a chip, shown or not


class View(ViewInput):
    view_id: int


# --- Models: graphs


def _check_summary(metric: MetricKey, summary: Summary) -> None:
    if summary not in METRICS[metric].summaries:
        raise ValueError(f"{summary.capitalize()} is not available for {METRICS[metric].name}")


class GraphSeries(BaseModel):
    metric: MetricKey
    day_summary: Summary

    @model_validator(mode="after")
    def _summary_fits_metric(self) -> GraphSeries:
        _check_summary(self.metric, self.day_summary)
        return self


class LineSeries(GraphSeries):
    band: bool = False  # min-max area; only with `mean`

    @model_validator(mode="after")
    def _band_needs_mean(self) -> LineSeries:
        if self.band and self.day_summary != "mean":
            raise ValueError("band works only with day_summary 'mean'")
        return self


class TotalSeries(BaseModel):
    metric: MetricKey
    summary: Summary | Literal["top3"]

    @model_validator(mode="after")
    def _summary_fits_metric(self) -> TotalSeries:
        if self.summary != "top3":
            _check_summary(self.metric, self.summary)
        return self


class ComparePeriod(BaseModel):
    """The same chart, this far back."""

    amount: int = Field(ge=1, le=100)
    unit: ChartGranularity


class TimeOptions(BaseModel):
    series: list[LineSeries] | GraphSeries  # each graph type narrows it
    granularity: ChartGranularity
    period_summary: Summary
    granularity_configurable: bool = False  # the user can change it in the chart's settings

    @model_validator(mode="after")
    def _period_sum_fits_a_metric(self) -> TimeOptions:
        """The metrics share `period_summary`, so one that adds up is enough. Counted rides always add up."""
        series = self.series if isinstance(self.series, list) else [self.series]
        if self.period_summary == "sum" and not any(
            s.day_summary == "count" or METRICS[s.metric].adds_up for s in series
        ):
            names = ", ".join(METRICS[s.metric].name for s in series)
            raise ValueError(f"Sum per period is not available for {names}")
        return self


class LineGraph(TimeOptions):
    type: Literal["line"]
    series: list[LineSeries] = Field(min_length=1, max_length=4)
    compare: list[ComparePeriod] = Field(default=[], max_length=4)

    @model_validator(mode="after")
    def _compare_needs_one_metric(self) -> LineGraph:
        if self.compare and len(self.series) > 1:
            raise ValueError("compare works only with one metric")
        return self


class BarTotalGraph(BaseModel):
    type: Literal["bar_total"]
    series: list[TotalSeries] = Field(min_length=1, max_length=4)


class BarTimeGraph(TimeOptions):
    type: Literal["bar_time"]
    series: GraphSeries


class ScatterGraph(TimeOptions):
    type: Literal["scatter"]
    series: GraphSeries
    threshold_pct: float = Field(default=20, ge=0, le=100)  # keep points >= max - (max - min) x threshold
    threshold_configurable: bool = False


class GraphInput(BaseModel):
    name: Name
    definition: Annotated[LineGraph | BarTotalGraph | BarTimeGraph | ScatterGraph, Field(discriminator="type")]


class Graph(GraphInput):
    graph_id: int


# --- Endpoints: pins


@router.get("/pins", response_model=list[RiderId], summary="Pinned riders")
def pins(user: CurrentUser, conn: ReadConnection) -> list[int]:
    return store.list_pins(conn, user.id)


@router.put("/pins/{rider_id}", status_code=204, summary="Pin a rider", responses=NOT_FOUND)
def pin(rider_id: ItemId, user: CurrentUser, transaction: Transaction) -> None:
    """Pinning a pinned rider changes nothing."""
    with transaction() as conn:
        if not store.add_pin(conn, user.id, rider_id):
            raise HTTPException(status_code=404, detail="There is no such rider.")


@router.delete("/pins/{rider_id}", status_code=204, summary="Unpin a rider")
def unpin(rider_id: ItemId, user: CurrentUser, transaction: Transaction) -> None:
    """Unpinning a rider who isn't pinned changes nothing."""
    with transaction() as conn:
        store.remove_pin(conn, user.id, rider_id)


# --- Endpoints: views


@router.get("/views", response_model=list[View], summary="Saved views, oldest first")
def views(user: CurrentUser, conn: ReadConnection) -> list[View]:
    rows = store.list_items(conn, VIEWS, user.id)
    return [View(view_id=row["item_id"], name=row["name"], **json.loads(row["definition"])) for row in rows]


@router.post("/views", response_model=View, status_code=201, summary="Save a view", responses=NAME_TAKEN)
def create_view(body: ViewInput, user: CurrentUser, transaction: Transaction) -> View:
    with _saving(transaction) as conn:
        view_id = store.add_item(conn, VIEWS, user.id, body.name, _view_definition(body))
    return View(view_id=view_id, **body.model_dump())


@router.put(
    "/views/{view_id}", response_model=View, summary="Rename or change a view", responses=NOT_FOUND | NAME_TAKEN
)
def update_view(view_id: ItemId, body: ViewInput, user: CurrentUser, transaction: Transaction) -> View:
    with _saving(transaction) as conn:
        if not store.update_item(conn, VIEWS, user.id, view_id, body.name, _view_definition(body)):
            raise _no_such_item()
    return View(view_id=view_id, **body.model_dump())


@router.delete("/views/{view_id}", status_code=204, summary="Delete a view", responses=NOT_FOUND)
def delete_view(view_id: ItemId, user: CurrentUser, transaction: Transaction) -> None:
    with transaction() as conn:
        if not store.delete_item(conn, VIEWS, user.id, view_id):
            raise _no_such_item()


def _view_definition(body: ViewInput) -> str:
    return body.model_dump_json(exclude={"name"})


# --- Endpoints: graphs


@router.get("/graphs", response_model=list[Graph], summary="The user's own graphs, oldest first")
def graphs(user: CurrentUser, conn: ReadConnection) -> list[Graph]:
    rows = store.list_items(conn, GRAPHS, user.id)
    return [Graph(graph_id=row["item_id"], name=row["name"], definition=json.loads(row["definition"])) for row in rows]


@router.post("/graphs", response_model=Graph, status_code=201, summary="Save a graph", responses=NAME_TAKEN)
def create_graph(body: GraphInput, user: CurrentUser, transaction: Transaction) -> Graph:
    with _saving(transaction) as conn:
        graph_id = store.add_item(conn, GRAPHS, user.id, body.name, body.definition.model_dump_json())
    return Graph(graph_id=graph_id, **body.model_dump())


@router.put("/graphs/{graph_id}", response_model=Graph, summary="Change a graph", responses=NOT_FOUND | NAME_TAKEN)
def update_graph(graph_id: ItemId, body: GraphInput, user: CurrentUser, transaction: Transaction) -> Graph:
    with _saving(transaction) as conn:
        if not store.update_item(conn, GRAPHS, user.id, graph_id, body.name, body.definition.model_dump_json()):
            raise _no_such_item()
    return Graph(graph_id=graph_id, **body.model_dump())


@router.delete("/graphs/{graph_id}", status_code=204, summary="Delete a graph", responses=NOT_FOUND)
def delete_graph(graph_id: ItemId, user: CurrentUser, transaction: Transaction) -> None:
    """Views that use it keep working: a client skips a graph that no longer exists."""
    with transaction() as conn:
        if not store.delete_item(conn, GRAPHS, user.id, graph_id):
            raise _no_such_item()


# --- Shared by views and graphs


@contextmanager
def _saving(transaction: Transaction) -> Iterator[Connection]:
    """A transaction in which a taken name becomes a 409."""
    try:
        with transaction() as conn:
            yield conn
    except NameTakenError:
        raise HTTPException(status_code=409, detail="You already use this name. Choose another one.") from None


def _no_such_item() -> HTTPException:
    return HTTPException(status_code=404, detail="This item doesn't exist any more.")
