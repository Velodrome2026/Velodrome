"""/api/metrics, /api/summary: ride, power, weight and questionnaire values.

Still to come: W/kg and weight (#30), the questionnaire (#40) and the real metric list (#44).

Every chart except the maps is drawn from POST /api/summary. It only reads; it is a POST because the
request is too long for an address.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from velodrome.api.contract import MAX_RIDERS, DateRange, ErrorBody, MetricKey, RiderId, Summary, sample_data
from velodrome.api.deps import ReadConnection
from velodrome.data.metrics import METRICS, MetricGroup
from velodrome.data.periods import Granularity, build_periods
from velodrome.data.ride_values import RIDE_METRICS, read_rides
from velodrome.data.summary import build_band, build_ride_values, summarise_days, summarise_periods, top_days

router = APIRouter(prefix="/api", tags=["metrics"])

# How days are combined into a period when the request doesn't say.
DEFAULT_PERIOD_SUMMARY: dict[Summary, Summary] = {
    "sum": "sum", "mean": "mean", "max": "max", "min": "min", "count": "sum",
}

# --- Models


class MetricInfo(BaseModel):
    key: MetricKey
    name: str
    unit: str  # "" when the value has none
    group: MetricGroup
    data_until: date | None  # the last day anyone has a value


class SeriesRequest(BaseModel):
    metric: MetricKey
    day_summary: Summary  # rides of one day -> one value
    period_summary: Summary | None = None  # days -> period; null = DEFAULT_PERIOD_SUMMARY
    band: bool = False  # also return the lowest and highest value of each period
    top: Annotated[int, Field(ge=0, le=3)] = 0  # also return the best days; only with granularity `range`


class SummaryRequest(DateRange):
    rider_ids: list[RiderId] = Field(min_length=1, max_length=MAX_RIDERS)
    granularity: Granularity
    series: list[SeriesRequest] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def _top_needs_range(self) -> SummaryRequest:
        if self.granularity != "range" and any(s.top for s in self.series):
            raise ValueError("top works only with granularity 'range'")
        return self


class TopDay(BaseModel):
    day: date
    value: float


class SeriesResult(BaseModel):
    rider_id: RiderId
    series: int  # position in the request's `series`, from 0
    values: list[float | None]  # one per period; null = no data
    low: list[float | None] | None  # null unless `band`
    high: list[float | None] | None
    top: list[TopDay] | None  # best first; null unless `top`
    uses_profile_weight: bool | None  # W/kg only: some values use the ProCyclingStats weight, not a weigh-in


class SummaryResult(BaseModel):
    periods: list[date]  # first day of each period, oldest first, with no gaps; week = Monday
    results: list[SeriesResult]  # one per rider and series, in the order of the request


# --- Endpoints


@router.get(
    "/metrics",
    response_model=list[MetricInfo],
    summary="Every metric a chart can show",
    dependencies=[Depends(sample_data)],
)
def metrics() -> list[MetricInfo]:
    return [
        MetricInfo(
            key=MetricKey(m.key),
            name=m.name,
            unit=m.unit,
            group=m.group,
            data_until=date(2024, 8, 14) if m.group == "wellness" else date(2026, 12, 23),
        )
        for m in METRICS.values()
    ]


@router.post(
    "/summary",
    response_model=SummaryResult,
    summary="Values per rider and period",
    responses={501: {"model": ErrorBody, "description": "A metric that isn't built yet"}},
)
def summary(body: SummaryRequest, conn: ReadConnection) -> SummaryResult:
    metrics = {str(s.metric) for s in body.series}
    if metrics - RIDE_METRICS:
        raise HTTPException(status_code=501, detail="This metric is not available yet.")
    return build_summary(body, read_rides(conn, body.rider_ids, body.start_date, body.end_date, metrics))


# --- Shaping


def build_summary(body: SummaryRequest, rides: Iterable[Mapping[str, Any]]) -> SummaryResult:
    periods = build_periods(body.start_date, body.end_date, body.granularity)
    rides_of = defaultdict(list)
    for ride in rides:
        rides_of[ride["cyclist_id"]].append(ride)
    results = [
        _build_series(rider_id, i, series, rides_of.get(rider_id, []), periods, body.granularity)
        for rider_id in body.rider_ids
        for i, series in enumerate(body.series)
    ]
    return SummaryResult(periods=periods, results=results)


def _build_series(
    rider_id: int,
    index: int,
    series: SeriesRequest,
    rides: list[Mapping[str, Any]],
    periods: list[date],
    granularity: Granularity,
) -> SeriesResult:
    values = build_ride_values(rides, series.metric)
    days = summarise_days(values, series.day_summary)
    period_summary = series.period_summary or DEFAULT_PERIOD_SUMMARY[series.day_summary]
    low, high = build_band(values, periods, granularity) if series.band else (None, None)
    top = [TopDay(day=day, value=value) for day, value in top_days(days, series.top)] if series.top else None
    return SeriesResult(
        rider_id=rider_id,
        series=index,
        values=summarise_periods(days, periods, granularity, period_summary),
        low=low,
        high=high,
        top=top,
        uses_profile_weight=None,  # W/kg only (#30)
    )
