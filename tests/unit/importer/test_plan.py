from datetime import date

from velodrome.importer.plan import Spell, Window, chunks, daily_chunks, month_end, windows

FROM = date(2024, 1, 1)
TODAY = date(2026, 11, 14)


def spell(cid, start, stop, tp=1000):
    return Spell(cid, None if tp is None else tp + cid, f"Rider {cid}", start, stop)


def test_window_is_padded_by_7_days_and_clipped_to_the_range():
    wins, _ = windows([spell(1, date(2025, 3, 10), date(2025, 6, 30))], FROM, TODAY)
    assert wins[0].ranges == ((date(2025, 3, 3), date(2025, 7, 7)),)


def test_never_before_the_start_nor_after_today():
    wins, _ = windows([spell(1, date(2023, 1, 1), date(2027, 12, 31))], FROM, TODAY)
    assert wins[0].ranges == ((FROM, TODAY),)


def test_spells_on_both_teams_merge_into_one_window():
    # dev team Jan-Jan, promoted to the main team on 2026-02-02
    wins, _ = windows([spell(1, date(2026, 1, 1), date(2026, 2, 1)), spell(1, date(2026, 2, 2), date(2026, 12, 31))], FROM, TODAY)
    assert wins[0].ranges == ((date(2025, 12, 25), TODAY),)


def test_riders_without_tp_id_are_reported_not_imported():
    wins, no_tp = windows([spell(1, date(2025, 1, 1), date(2025, 12, 31), tp=None)], FROM, TODAY)
    assert wins == [] and len(no_tp) == 1


def test_old_spells_are_ignored():
    wins, no_tp = windows([spell(1, date(2020, 1, 1), date(2022, 12, 31), tp=None), spell(2, date(2022, 1, 1), date(2023, 12, 31))], FROM, TODAY)
    assert no_tp == []
    assert wins[0].ranges == ((FROM, date(2024, 1, 7)),)  # padding reaches into 2024


def test_chunks_go_from_today_backwards_all_riders_per_month():
    wins = [
        Window(1, 11, "A", ((date(2026, 9, 15), TODAY),)),
        Window(2, 22, "B", ((date(2026, 10, 1), date(2026, 10, 20)),)),
    ]
    got = [(c.cyclist_id, c.month, c.start, c.end) for c in chunks(wins)]
    assert got == [
        (1, date(2026, 11, 1), date(2026, 11, 1), TODAY),
        (1, date(2026, 10, 1), date(2026, 10, 1), date(2026, 10, 31)),
        (2, date(2026, 10, 1), date(2026, 10, 1), date(2026, 10, 20)),
        (1, date(2026, 9, 1), date(2026, 9, 15), date(2026, 9, 30)),
    ]


def test_full_backfill_size_for_one_rider():
    wins, _ = windows([spell(1, date(2024, 1, 1), date(2026, 12, 31))], FROM, TODAY)
    cs = chunks(wins)
    assert len(cs) == 35  # Jan 2024 .. Nov 2026
    assert cs[0].month == date(2026, 11, 1) and cs[-1].month == date(2024, 1, 1)
    assert all(c.start.month == c.month.month and c.end <= month_end(c.month) for c in cs)


def test_two_spells_in_one_month_make_one_chunk():
    wins = [Window(1, 11, "A", ((date(2025, 5, 1), date(2025, 5, 5)), (date(2025, 5, 20), date(2025, 5, 31))))]
    (c,) = chunks(wins)
    assert (c.start, c.end) == (date(2025, 5, 1), date(2025, 5, 31))


def test_daily_covers_the_last_3_days_for_riders_still_in_their_window():
    wins = [
        Window(1, 11, "on roster", ((FROM, TODAY),)),
        Window(2, 22, "left 2026-11-05, +7 days", ((FROM, date(2026, 11, 12)),)),
        Window(3, 33, "left long ago", ((FROM, date(2025, 1, 7)),)),
    ]
    got = {(c.cyclist_id, c.start, c.end) for c in daily_chunks(wins, TODAY)}
    assert got == {(1, date(2026, 11, 12), TODAY), (2, date(2026, 11, 12), date(2026, 11, 12))}


def test_month_end():
    assert month_end(date(2024, 2, 1)) == date(2024, 2, 29)
    assert month_end(date(2026, 12, 1)) == date(2026, 12, 31)
