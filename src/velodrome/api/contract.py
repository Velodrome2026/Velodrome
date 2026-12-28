"""Types and rules shared by the API modules (docs/api-contract.md). Change them only in an agreed pull request."""

from __future__ import annotations

from datetime import date
from enum import StrEnum
from typing import Annotated, Literal

from fastapi import Path, Query, Response
from pydantic import BaseModel, Field, model_validator

from velodrome.data.metrics import METRICS, RADAR_DURATIONS
from velodrome.data.summary import Summary as Summary

MAX_RIDERS = 60  # more than the largest roster of one team and season
MAX_RANGE_DAYS = 12 * 366  # 2015 to today
SAMPLE_HEADER = "X-Sample-Data"

TeamKey = Literal["main", "development"]
PowerUnit = Literal["W", "W/kg"]
MetricKey = StrEnum("MetricKey", {key: key for key in METRICS})
RadarDuration = StrEnum("RadarDuration", {key: key for key in RADAR_DURATIONS})

RiderId = Annotated[int, Field(ge=1, description="`cyclist_id`, never the TrainingPeaks id")]
ItemId = Annotated[int, Path(ge=1, le=2**31 - 1)]  # the id columns are int
Season = Annotated[int, Query(ge=2015, le=2100, description="Calendar year")]
RiderIds = Annotated[list[RiderId], Query(min_length=1, max_length=MAX_RIDERS, description="Repeat for each rider")]


class ErrorBody(BaseModel):
    detail: str  # one sentence that can be shown to the user


class DateRange(BaseModel):
    """Both days are included."""

    start_date: date
    end_date: date

    @model_validator(mode="after")
    def _in_order(self) -> DateRange:
        if self.start_date > self.end_date:
            raise ValueError("start_date is after end_date")
        if (self.end_date - self.start_date).days >= MAX_RANGE_DAYS:
            raise ValueError("the date range is longer than 12 years")
        return self


class RosterQuery(DateRange):
    team: TeamKey
    season: Season


def sample_data(response: Response) -> None:
    """Marks an endpoint that still returns made-up data. Remove it when the real code goes in."""
    response.headers[SAMPLE_HEADER] = "true"
