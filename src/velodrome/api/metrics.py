"""/api/metrics, /api/summary: ride, power, weight and questionnaire values. Real code: #29, #30, #40, #44.

Every chart except the maps is drawn from POST /api/summary. It only reads; it is a POST because the
request is too long for an address.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from velodrome.api.contract import MAX_RIDERS, DateRange, MetricKey, RiderId, Summary, sample_data
from velodrome.data.metrics import METRICS, MetricGroup
from velodrome.data.periods import Granularity, build_periods

router = APIRouter(prefix="/api", tags=["metrics"], dependencies=[Depends(sample_data)])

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


@router.get("/metrics", response_model=list[MetricInfo], summary="Every metric a chart can show")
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


@router.post("/summary", response_model=SummaryResult, summary="Values per rider and period")
def summary(body: SummaryRequest) -> SummaryResult:
    periods = build_periods(body.start_date, body.end_date, body.granularity)
    results = [
        _sample_result(rider_id, i, series, periods)
        for rider_id in body.rider_ids
        for i, series in enumerate(body.series)
    ]
    return SummaryResult(periods=periods, results=results)


def _sample_result(rider_id: int, index: int, series: SeriesRequest, periods: list[date]) -> SeriesResult:
    """Repeatable made-up values, with a gap in every fifth period."""
    values = [None if i % 5 == 4 else 50.0 + (rider_id * 7 + index * 11 + i * 13) % 50 for i in range(len(periods))]
    return SeriesResult(
        rider_id=rider_id,
        series=index,
        values=values,
        low=[v if v is None else v - 5 for v in values] if series.band else None,
        high=[v if v is None else v + 5 for v in values] if series.band else None,
        top=[TopDay(day=periods[0], value=99.0 - i) for i in range(series.top)] if series.top else None,
        uses_profile_weight=False if METRICS[series.metric].unit == "W/kg" else None,
    )
