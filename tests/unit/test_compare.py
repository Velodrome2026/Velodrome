from datetime import date, datetime

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from velodrome.api.app import create_app
from velodrome.api.compare import COMPARE_SECONDS, parse_ids, percent_rank, rank_power, team_bests, team_place
from velodrome.api.deps import get_connection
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
    assert best[6][1200].wkg == 360 / 70  # unrounded until rank_power
    team, ranked = rank_power(best)
    assert ranked[6][3].wkg == round(360 / 70, 2)  # rounded in the response
    assert [t.seconds for t in team] == list(COMPARE_SECONDS)
    assert team[0].riders == 6
    # The strongest rider is 1st of 6 (#1 = best) and drawn at 100 on the radar; the weakest is 6th of 6.
    assert [(p.place, p.of, p.percentile) for p in ranked[6]] == [(1, 6, 100.0)] * 4
    assert (ranked[1][0].place, ranked[1][0].of, ranked[1][0].percentile) == (6, 6, 0)


def test_bests_and_places_use_exact_wkg_not_the_rounded_one():
    weights = {i: Weights([], [], 70.0) for i in range(1, 7)}
    rows = [
        ride(1, 5.894 * 70, 11),  # rider 1's best: 5.894 W/kg (5.89 when rounded)
        ride(1, 5.892 * 70, 12, day=date(2023, 6, 1)),  # later and lower: must not replace it
        ride(2, 5.891 * 70, 21),  # also 5.89 when rounded, but lower than rider 1
    ] + [ride(i, 300, 100 + i) for i in range(3, 7)]  # four more riders, all weaker
    best = team_bests(rows, weights)
    assert best[1][1200].ride_id == 11 and best[1][1200].date == date(2023, 5, 1)
    _, ranked = rank_power(best)
    one, two = ranked[1][3], ranked[2][3]
    assert one.wkg == two.wkg == 5.89  # shown rounded ...
    assert (one.place, two.place) == (1, 2)  # ... but placed on exact values: no shared 1st


def test_team_place_is_one_for_the_best_and_ties_share_the_better_place():
    values = [6.4, 5.9, 5.9, 5.2]
    assert team_place(6.4, values) == 1
    assert team_place(5.9, values) == 2  # two riders share 2nd
    assert team_place(5.2, values) == 4  # no 3rd: the next rider is 4th


def test_no_place_when_fewer_than_five_riders_have_a_value():
    weights = {i: Weights([], [], 70.0) for i in range(1, 4)}
    team, ranked = rank_power(team_bests([ride(i, 300, i) for i in range(1, 4)], weights))
    assert team == []
    p = ranked[1][0]
    assert p.wkg is not None and (p.place, p.of, p.percentile) == (None, None, None)


class NoDatabase:
    """A connection the test expects never to be used."""

    def execute(self, *args, **kwargs):
        raise AssertionError("the window should be refused before any query")


@pytest.mark.parametrize(
    "query",
    [
        "&from=2023-03-01",  # only one end
        "&to=2023-03-31",
        "&from=2023-03-31&to=2023-03-01",  # backwards
        "&from=2022-12-20&to=2023-01-05",  # crosses New Year
        "&from=2023-02-30&to=2023-03-01",  # not a date
    ],
)
def test_compare_refuses_a_window_it_cant_use(query):
    app = create_app()
    app.dependency_overrides[get_connection] = lambda: NoDatabase()
    response = TestClient(app).get(f"/api/compare?season=2023&riders=1,2{query}")
    assert response.status_code == 422
