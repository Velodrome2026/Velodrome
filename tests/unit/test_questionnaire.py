from datetime import date

import pytest

from velodrome.api.questionnaire import build_questionnaire
from velodrome.data.questionnaire import (
    QUESTIONS,
    clean_answer,
    coach_display_name,
    daily_answers,
    week_start,
    weekly_ratings,
)


def row(day=date(2023, 3, 1), **overrides):
    base = {col: 7.0 for col in QUESTIONS.values()}
    base.update(day=day, sleep_hours=8.5, bedtime="11:00 PM", wake_time="7:30 AM", travel_hours=0)
    base.update(overrides)
    return base


def test_clean_answer_maps_columns_to_question_keys():
    a = clean_answer(row(fatigue_level_today=4.5, stress_level=9))
    assert a.scores["freshness"] == 4.5
    assert a.scores["calm"] == 9
    assert a.bedtime == "23:00" and a.wake_time == "07:30"
    assert a.sleep_hours == 8.5


def test_training_satisfaction_zero_is_blank_but_other_zeros_are_answers():
    a = clean_answer(row(mood_train_satisfaction=0, mood_feeling=0))
    assert "training_satisfaction" not in a.scores
    assert a.scores["mood"] == 0


def test_all_zero_submission_is_dropped():
    assert clean_answer(row(**{col: 0 for col in QUESTIONS.values()})) is None


@pytest.mark.parametrize("hours", [0, 1.5, 15, 31])
def test_unbelievable_sleep_hours_are_left_out(hours):
    assert clean_answer(row(sleep_hours=hours)).sleep_hours is None


def test_out_of_range_scores_and_odd_times_are_left_out():
    a = clean_answer(row(sleep_quality=12, bedtime="late", travel_hours=30))
    assert "sleep_quality" not in a.scores
    assert a.bedtime is None
    assert a.travel_hours is None


def test_two_rows_on_one_day_are_averaged():
    days = daily_answers([row(mood_feeling=6), row(mood_feeling=8, travel_hours=3), row(day=date(2023, 3, 2))])
    assert [d.day for d in days] == [date(2023, 3, 1), date(2023, 3, 2)]
    assert days[0].scores["mood"] == 7
    assert days[0].travel_hours == 3


def test_coach_names_read_as_first_last_and_spellings_merge():
    assert coach_display_name("O'GRADY Ciaran") == "Ciaran O'Grady"
    assert coach_display_name("PLAZA MOLINA Ruben") == "Ruben Plaza Molina"
    assert coach_display_name("PLAZA Ruben") == "Ruben Plaza Molina"
    assert coach_display_name("ROZDILSKY Christopher") == "Chris Rozdilsky"


def test_week_starts_on_monday():
    assert week_start(date(2023, 3, 1)) == date(2023, 2, 27)  # a Wednesday
    assert week_start(date(2023, 2, 27)) == date(2023, 2, 27)


def test_weekly_ratings_drop_zero_and_average_coaches():
    rows = [
        {"day": date(2023, 2, 27), "coach": "BAILEY David", "rating": 6},
        {"day": date(2023, 2, 27), "coach": "SALDANHA Paulo", "rating": 8},
        {"day": date(2023, 3, 6), "coach": "BAILEY David", "rating": 0},
    ]
    weeks = weekly_ratings(rows)
    assert len(weeks) == 1
    assert weeks[0].rating == 7
    assert weeks[0].ratings == [("David Bailey", 6), ("Paulo Saldanha", 8)]


def test_build_questionnaire_counts_and_typical_values():
    answers = [row(day=date(2023, 1, d), mood_feeling=d, travel_hours=2 if d == 2 else 0) for d in (1, 2, 3)]
    answers.append(row(day=date(2023, 1, 4), mood_train_satisfaction=0))
    coach = [{"day": date(2023, 1, 2), "coach": "BAILEY David", "rating": 7}]
    q = build_questionnaire(
        2023, "with_team", (["Derek Gee"], ["Gee"]), answers, coach, (date(2024, 8, 14), date(2025, 1, 21))
    )
    assert q.season_days == 365
    assert q.answered_days == 4
    assert q.measures["mood"].median == 2.5  # median of 1, 2, 3, 7
    assert q.measures["training_satisfaction"].days == 3
    assert q.satisfaction_blanks == 1
    assert (q.travel_days, q.travel_hours) == (1, 2)
    assert q.coach_median == 7
    assert q.names_used == ["Derek Gee"] and q.names_to_review == ["Gee"]
    assert q.days[0].sleep_hours == 8.5
