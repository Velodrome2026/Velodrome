from datetime import date

from velodrome.data.seasons import season_roles, season_weeks, week_start


def test_season_weeks_cover_the_year_from_monday():
    weeks = season_weeks(2024)
    assert weeks[0] == date(2024, 1, 1)  # 1 Jan 2024 is a Monday
    assert weeks[-1] == date(2024, 12, 30)
    assert len(weeks) == 53
    assert season_weeks(2023)[0] == date(2022, 12, 26)  # the week holding 1 Jan 2023


def test_week_start_is_the_monday_of_the_week():
    assert week_start(date(2024, 3, 10)) == date(2024, 3, 4)  # a Sunday
    assert week_start(date(2024, 3, 4)) == date(2024, 3, 4)


def spell(**over):
    return {"cyclist_id": 1, "team_id": 2523, "start_date": date(2021, 1, 1), "stop_date": date(2021, 12, 31)} | over


def test_rider_who_moved_team_counts_for_the_later_team_whatever_the_row_order():
    development = spell(team_id=5034, stop_date=date(2021, 6, 30))
    main = spell(team_id=2525, start_date=date(2021, 7, 1))
    assert season_roles([development, main]) == {1: "main"}
    assert season_roles([main, development]) == {1: "main"}


def test_spells_with_the_same_dates_give_the_same_team_whatever_the_row_order():
    main, development = spell(team_id=2523), spell(team_id=5034)
    assert season_roles([main, development]) == season_roles([development, main]) == {1: "development"}


def test_spell_without_dates_is_read_as_the_whole_season():
    rows = [spell(cyclist_id=2, team_id=5034, start_date=None, stop_date=None)]
    assert season_roles(rows) == {2: "development"}
    assert season_roles([]) == {}
