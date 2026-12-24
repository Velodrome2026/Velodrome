"""/api/metrics, /api/summary: ride, power, weight and questionnaire values.

Still to come: the questionnaire (#40).

Every chart except the maps is drawn from POST /api/summary. It only reads; it is a POST because the
request is too long for an address.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator

from velodrome.api.contract import MAX_RIDERS, DateRange, ErrorBody, MetricKey, RiderId, Summary
from velodrome.api.deps import ReadConnection
from velodrome.data.last_days import read_last_days
from velodrome.data.metrics import METRICS, MetricGroup
from velodrome.data.periods import Granularity, build_periods
from velodrome.data.ride_values import RIDE_METRICS, read_rides
from velodrome.data.summary import (
    RideValue, build_band, build_ride_values, build_weigh_in_values, summarise_days, summarise_periods, top_days,
)
from velodrome.data.weight import RiderWeights, read_weights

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
    summaries: list[Summary]  # the ones a user's graph may use; `sum` only when the metric adds up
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


@router.get("/metrics", response_model=list[MetricInfo], summary="Every metric a chart can show")
def metrics(conn: ReadConnection) -> list[MetricInfo]:
    last_days = read_last_days(conn)
    return [
        MetricInfo(
            key=MetricKey(m.key),
            name=m.name,
            unit=m.unit,
            group=m.group,
            summaries=m.summaries,
            data_until=last_days[m.key],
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
    if metrics - RIDE_METRICS - {"weight_kg"}:
        raise HTTPException(status_code=501, detail="This metric is not available yet.")
    ride_metrics = metrics & RIDE_METRICS
    rides = read_rides(conn, body.rider_ids, body.start_date, body.end_date, ride_metrics) if ride_metrics else []
    weights = read_weights(conn, body.rider_ids) if "weight_kg" in metrics else {}
    return build_summary(body, rides, weights)


# --- Shaping


def build_summary(
    body: SummaryRequest, rides: Iterable[Mapping[str, Any]], weights: Mapping[int, RiderWeights]
) -> SummaryResult:
    """`weights` is needed only for `weight_kg`."""
    periods = build_periods(body.start_date, body.end_date, body.granularity)
    rides_of = defaultdict(list)
    for ride in rides:
        rides_of[ride["cyclist_id"]].append(ride)
    results = []
    for rider_id in body.rider_ids:
        for i, series in enumerate(body.series):
            uses_profile = None
            if series.metric == "weight_kg":
                values = build_weigh_in_values(weights[rider_id].weigh_ins, body.start_date, body.end_date)
            else:
                own = rides_of.get(rider_id, [])
                values = build_ride_values(own, series.metric)
                if METRICS[series.metric].unit == "W/kg":
                    uses_profile = any(r["is_profile_weight"] and r[series.metric] is not None for r in own)
            results.append(_build_series(rider_id, i, series, values, uses_profile, periods, body.granularity))
    return SummaryResult(periods=periods, results=results)


def _build_series(
    rider_id: int,
    index: int,
    series: SeriesRequest,
    values: list[RideValue],
    uses_profile_weight: bool | None,
    periods: list[date],
    granularity: Granularity,
) -> SeriesResult:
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
        uses_profile_weight=uses_profile_weight,
    )
