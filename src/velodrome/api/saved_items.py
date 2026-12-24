"""/api/pins, /api/views, /api/graphs: what a user saves. Real code: #33, #43, #44.

Always the signed-in user's own items: no request carries a user id. An item that doesn't exist and an item
of another user both answer 404.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path
from pydantic import BaseModel, Field, model_validator

from velodrome.api.contract import ErrorBody, MetricKey, RiderId, Summary, sample_data

router = APIRouter(prefix="/api", tags=["saved items"], dependencies=[Depends(sample_data)])

NOT_FOUND = {404: {"model": ErrorBody, "description": "The user has no such item"}}
NAME_TAKEN = {409: {"model": ErrorBody, "description": "The user already has an item with this name"}}

Name = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^\S(.*\S)?$")]
ItemId = Annotated[int, Path(ge=1)]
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


class GraphSeries(BaseModel):
    metric: MetricKey
    day_summary: Summary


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


class ComparePeriod(BaseModel):
    """The same chart, this far back."""

    amount: int = Field(ge=1, le=100)
    unit: ChartGranularity


class TimeOptions(BaseModel):
    granularity: ChartGranularity
    period_summary: Summary
    granularity_configurable: bool = False  # the user can change it in the chart's settings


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
def pins() -> list[int]:
    return [2]


@router.put("/pins/{rider_id}", status_code=204, summary="Pin a rider", responses=NOT_FOUND)
def pin(rider_id: ItemId) -> None:
    """Pinning a pinned rider changes nothing."""


@router.delete("/pins/{rider_id}", status_code=204, summary="Unpin a rider")
def unpin(rider_id: ItemId) -> None:
    """Unpinning a rider who isn't pinned changes nothing."""


# --- Endpoints: views

SAMPLE_SHOWN = [ChartRef(basic="trainings-total"), ChartRef(basic="climb-trend")]


@router.get("/views", response_model=list[View], summary="Saved views, oldest first")
def views() -> list[View]:
    return [View(view_id=1, name="Sample view", shown=SAMPLE_SHOWN, available=SAMPLE_SHOWN)]


@router.post("/views", response_model=View, status_code=201, summary="Save a view", responses=NAME_TAKEN)
def create_view(body: ViewInput) -> View:
    return View(view_id=2, **body.model_dump())


@router.put(
    "/views/{view_id}", response_model=View, summary="Rename or change a view", responses=NOT_FOUND | NAME_TAKEN
)
def update_view(view_id: ItemId, body: ViewInput) -> View:
    return View(view_id=view_id, **body.model_dump())


@router.delete("/views/{view_id}", status_code=204, summary="Delete a view", responses=NOT_FOUND)
def delete_view(view_id: ItemId) -> None:
    pass


# --- Endpoints: graphs

SAMPLE_GRAPH = LineGraph(
    type="line",
    series=[LineSeries(metric=MetricKey("tss"), day_summary="sum")],
    granularity="week",
    period_summary="sum",
)


@router.get("/graphs", response_model=list[Graph], summary="The user's own graphs, oldest first")
def graphs() -> list[Graph]:
    return [Graph(graph_id=1, name="Sample graph", definition=SAMPLE_GRAPH)]


@router.post("/graphs", response_model=Graph, status_code=201, summary="Save a graph", responses=NAME_TAKEN)
def create_graph(body: GraphInput) -> Graph:
    return Graph(graph_id=2, **body.model_dump())


@router.put("/graphs/{graph_id}", response_model=Graph, summary="Change a graph", responses=NOT_FOUND | NAME_TAKEN)
def update_graph(graph_id: ItemId, body: GraphInput) -> Graph:
    return Graph(graph_id=graph_id, **body.model_dump())


@router.delete("/graphs/{graph_id}", status_code=204, summary="Delete a graph", responses=NOT_FOUND)
def delete_graph(graph_id: ItemId) -> None:
    """Views that use it keep working: a client skips a graph that no longer exists."""
