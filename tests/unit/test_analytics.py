from datetime import date

from fastapi.testclient import TestClient

from velodrome.api.analytics import build_weekly_training
from velodrome.api.app import create_app
from velodrome.api.deps import get_connection


def spell(**over):
    return {"cyclist_id": 1, "team_id": 2523, "start_date": date(2024, 1, 1), "stop_date": date(2024, 12, 31)} | over


def day(**over):
    return {"cyclist_id": 1, "day": date(2024, 3, 5), "rides": 1, "hours": 3.0, "tss": 150.0} | over


def week(result, monday):
    return next(w for w in result.weeks if w.start == monday)


END = date(2024, 12, 31)  # the last day with a ride in the database


def test_rider_days_are_totalled_into_monday_weeks():
    rows = [
        day(),
        day(day=date(2024, 3, 10), rides=2, hours=4.26, tss=200.4),  # Sunday of the same week
        day(cyclist_id=2, day=date(2024, 3, 6), hours=2.0, tss=90.0),
        day(day=date(2024, 3, 11)),  # the next Monday
    ]
    result = build_weekly_training(2024, None, [spell(), spell(cyclist_id=2)], rows, END)
    w = week(result, date(2024, 3, 4))
    assert (w.rides, w.hours, w.tss, w.riders) == (4, 9.3, 440, 2)
    assert week(result, date(2024, 3, 11)).riders == 1
    assert result.riders == 2


def test_every_week_of_the_season_is_there_and_a_week_without_rides_is_zero():
    result = build_weekly_training(2024, None, [spell()], [], END)
    assert len(result.weeks) == 53
    assert all((w.rides, w.hours, w.tss, w.riders) == (0, 0.0, 0, 0) for w in result.weeks)


def test_first_days_of_january_land_in_the_week_that_started_in_december():
    result = build_weekly_training(2023, None, [spell()], [day(day=date(2023, 1, 1))], END)
    assert result.weeks[0].start == date(2022, 12, 26)
    assert result.weeks[0].rides == 1


def test_ride_without_time_or_tss_still_counts_as_a_ride():
    result = build_weekly_training(2024, None, [spell()], [day(hours=None, tss=None)], END)
    w = week(result, date(2024, 3, 4))
    assert (w.rides, w.hours, w.tss, w.riders) == (1, 0.0, 0, 1)


def test_team_filter_keeps_only_that_teams_riders():
    roster = [spell(), spell(cyclist_id=2, team_id=5034)]
    rows = [day(), day(cyclist_id=2, hours=1.5)]
    main = build_weekly_training(2024, "main", roster, rows, END)
    development = build_weekly_training(2024, "development", roster, rows, END)
    assert (main.riders, week(main, date(2024, 3, 4)).hours) == (1, 3.0)
    assert (development.riders, week(development, date(2024, 3, 4)).hours) == (1, 1.5)
    assert main.team == "main"


def test_rider_who_moved_team_mid_season_counts_for_the_later_team_all_season():
    roster = [
        spell(team_id=5034, stop_date=date(2024, 6, 30)),
        spell(team_id=2523, start_date=date(2024, 7, 1)),
    ]
    rows = [day()]  # a March ride, while still on the development team
    assert week(build_weekly_training(2024, "main", roster, rows, END), date(2024, 3, 4)).rides == 1
    assert build_weekly_training(2024, "development", roster, rows, END).riders == 0


def test_rides_of_someone_not_on_the_roster_are_ignored():
    result = build_weekly_training(2024, None, [spell()], [day(cyclist_id=99)], END)
    assert week(result, date(2024, 3, 4)).rides == 0


def test_weeks_after_the_data_ends_are_left_out_not_shown_as_zero():
    result = build_weekly_training(2024, None, [spell()], [day()], date(2024, 3, 6))  # a Wednesday
    assert result.weeks[-1].start == date(2024, 3, 4)  # the week holding the last day stays
    assert len(result.weeks) == 10
    assert result.data_ends == date(2024, 3, 6)


def test_a_season_after_the_data_ends_or_without_any_rides_has_no_weeks():
    assert build_weekly_training(2025, None, [spell()], [], END).weeks == []
    assert build_weekly_training(2024, None, [spell()], [], None).weeks == []


class FakeRows:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self.rows

    def scalar(self):
        return self.rows


class FakeConnection:
    """Answers the roster query and the rider-days query with rows shaped like the real ones."""

    def __init__(self, roster, days):
        self.roster, self.days = roster, days

    def execute(self, statement, params=None):
        sql = str(statement)
        if "MAX(workout_datetime)" in sql:
            return FakeRows(END)
        return FakeRows(self.days if "GROUP BY" in sql else self.roster)


def client(roster, days=()):
    app = create_app()
    app.dependency_overrides[get_connection] = lambda: FakeConnection(list(roster), list(days))
    return TestClient(app)


def test_weekly_training_endpoint():
    response = client([spell()], [day()]).get("/api/analytics/weekly-training", params={"season": 2024, "team": "main"})
    assert response.status_code == 200
    body = response.json()
    assert (body["season"], body["team"], body["riders"], body["data_ends"]) == (2024, "main", 1, "2024-12-31")
    assert {"start": "2024-03-04", "rides": 1, "hours": 3.0, "tss": 150, "riders": 1} in body["weeks"]


def test_weekly_training_endpoint_404_when_no_roster():
    response = client([]).get("/api/analytics/weekly-training", params={"season": 2001})
    assert response.status_code == 404
    assert response.json() == {"detail": "No team roster for 2001."}


def test_weekly_training_endpoint_validates_season_and_team():
    c = client([spell()])
    assert c.get("/api/analytics/weekly-training").status_code == 422
    assert c.get("/api/analytics/weekly-training", params={"season": 2024, "team": "women"}).status_code == 422
