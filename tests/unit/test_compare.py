from datetime import date, datetime

import pytest
from fastapi import HTTPException

from velodrome.api.compare import COMPARE_SECONDS, parse_ids, percent_rank, rank_power, team_bests
from velodrome.data.power import DURATIONS, Weights


def test_percent_rank_counts_others_below_and_half_the_ties():
    values = [1.0, 2.0, 3.0, 4.0, 5.0]
    assert percent_rank(5.0, values) == 100
    assert percent_rank(1.0, values) == 0
    assert percent_rank(3.0, values) == 50
    assert percent_rank(2.0, [2.0, 2.0, 1.0]) == 75  # one below, one tie (half)


def test_parse_ids():
    assert parse_ids("3,1,3") == [3, 1]
    with pytest.raises(HTTPException):
        parse_ids("a,b")
    with pytest.raises(HTTPException):
        parse_ids("1,2,3,4,5,6,7")
    with pytest.raises(HTTPException):
        parse_ids("")


def ride(rider, watts, ride_id, day=date(2023, 5, 1)):
    row = {"cyclist_id": rider, "workout_id": ride_id, "workout_datetime": datetime(day.year, day.month, day.day)}
    row.update({f"best_{s}": None for s in DURATIONS})
    row.update({"best_5": watts * 3, "best_60": watts * 1.6, "best_300": watts * 1.2, "best_1200": watts})
    return row


def test_season_best_by_wkg_and_ranks_against_the_team():
    weights = {i: Weights([], [], 70.0) for i in range(1, 7)}
    rows = [ride(i, 300 + 10 * i, 100 + i) for i in range(1, 7)] + [ride(1, 280, 200)]  # a weaker ride for rider 1
    best = team_bests(rows, weights)
    assert best[1][1200].watts == 310 and best[1][1200].ride_id == 101
    assert best[6][1200].wkg == round(360 / 70, 2)
    team, ranked = rank_power(best)
    assert [t.seconds for t in team] == list(COMPARE_SECONDS)
    assert team[0].riders == 6
    assert [p.rank for p in ranked[6]] == [100.0] * 4
    assert ranked[1][0].rank == 0


def test_no_rank_when_fewer_than_five_riders_have_a_value():
    weights = {i: Weights([], [], 70.0) for i in range(1, 4)}
    team, ranked = rank_power(team_bests([ride(i, 300, i) for i in range(1, 4)], weights))
    assert team == []
    assert ranked[1][0].wkg is not None and ranked[1][0].rank is None
