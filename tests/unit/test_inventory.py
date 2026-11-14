from datetime import date, datetime

from velodrome.db import inventory as inv


def test_quote_escapes_brackets():
    assert inv.quote("IF") == "[IF]"
    assert inv.quote("a]b") == "[a]]b]"


def test_string_column_counts_blank_as_missing_and_never_reads_values():
    exprs = dict(inv.column_exprs(0, "rider_name", "varchar"))
    assert set(exprs) == {"c0_filled", "c0_distinct"}
    assert "NULLIF(LTRIM(RTRIM(t.[rider_name])), '')" in exprs["c0_filled"]
    # No MIN/MAX on text: the report must not contain names or other text values.
    assert not any("MIN(" in e or "MAX(" in e for e in exprs.values())


def test_numeric_column_has_nonzero_min_max():
    exprs = dict(inv.column_exprs(3, "tss_actual", "float"))
    assert set(exprs) == {"c3_filled", "c3_nonzero", "c3_min", "c3_max"}


def test_id_columns_have_no_min_max():
    assert set(dict(inv.column_exprs(0, "workout_tp_id", "bigint"))) == {"c0_filled", "c0_nonzero"}
    assert set(dict(inv.column_exprs(0, "w_id", "int"))) == {"c0_filled", "c0_nonzero"}
    assert inv.is_id("cyclist_id") and inv.is_id("ID") and not inv.is_id("idle_time")


def test_bit_column_has_no_min_max():
    assert set(dict(inv.column_exprs(1, "hidden", "bit"))) == {"c1_filled", "c1_nonzero"}


def test_private_date_column_has_no_min_max():
    assert set(dict(inv.column_exprs(2, "date_of_birth", "date"))) == {"c2_filled"}
    assert set(dict(inv.column_exprs(2, "date_", "date"))) == {"c2_filled", "c2_min", "c2_max"}


def test_column_stats_sql_shape():
    sql = inv.column_stats_sql("workouts", [("IF", "float"), ("tags", "varchar")])
    assert sql.startswith("SELECT COUNT_BIG(*) AS n, ")
    assert sql.endswith("FROM dbo.[workouts] AS t")
    assert "t.[IF]" in sql and "c1_distinct" in sql


def test_year_and_summary_sql_use_join():
    spec = inv.SPECS["workouts_powers"]
    assert "LEFT JOIN dbo.workouts" in inv.by_year_sql("workouts_powers", spec)
    assert "GROUP BY YEAR(w.workout_datetime)" in inv.by_year_sql("workouts_powers", spec)
    assert "COUNT(DISTINCT w.cyclist_id)" in inv.summary_sql("workouts_powers", spec)


def test_season_tables_use_year_column():
    spec = inv.SPECS["cyclists_teams"]
    assert inv.year_expr(spec) == "t.season"
    assert "MIN(t.season)" in inv.summary_sql("cyclists_teams", spec)


def test_tables_without_date_or_rider_skip_those_queries():
    assert inv.summary_sql("cyclists", inv.TableSpec()) is None
    assert inv.by_year_sql("cyclists", inv.TableSpec()) is None


def test_pct():
    assert inv.pct(None, 10) == ""
    assert inv.pct(0, 10) == "0%"
    assert inv.pct(1, 1000) == "<1%"
    assert inv.pct(999, 1000) == ">99%"
    assert inv.pct(10, 10) == "100%"
    assert inv.pct(1, 3) == "33%"
    assert inv.pct(0, 0) == "–"


def test_fmt_value():
    assert inv.fmt_value(None) == ""
    assert inv.fmt_value(datetime(2024, 12, 31, 18, 5)) == "2024-12-31"
    assert inv.fmt_value(date(2021, 1, 7)) == "2021-01-07"
    assert inv.fmt_value(2024) == "2024"  # years stay without a separator
    assert inv.fmt_value(123824) == "123,824"
    assert inv.fmt_value(0.4671) == "0.4671"
    assert inv.fmt_value(42949700.0) == "42,949,700"


def _sample() -> list[inv.TableStats]:
    workouts = inv.TableStats(
        name="workouts",
        rows=10,
        columns=[
            inv.ColumnStats("cyclist_id", "int", filled=10, nonzero=10, min=1, max=9),
            inv.ColumnStats("workout_title", "varchar", filled=6, distinct=4),
            inv.ColumnStats("cyclist_mass", "float", filled=0, nonzero=0),
        ],
        first=datetime(2013, 5, 1),
        last=datetime(2024, 12, 31),
        riders=3,
        by_year={2013: (2, 1), 2014: (1, 1), 2024: (7, 3)},
    )
    forms = inv.TableStats(
        name="gs_rider_crashes", rows=4, rider_label="names",
        columns=[inv.ColumnStats("rider_name", "varchar", filled=4, distinct=2)],
        first=date(2022, 1, 1), last=date(2023, 1, 1), riders=2,
        by_year={2022: (3, 2), 2023: (1, 1), None: (0, None)},
    )
    return [workouts, forms]


def test_render_summary_and_years():
    md = inv.render(_sample(), ["tp_weights"], "TestDB", datetime(2026, 11, 10, 13, 0))
    assert "from `TestDB`" in md
    assert "| `workouts` | 10 | 2013-05-01 | 2024-12-31 | 3 riders | 3 | 1 |" in md
    assert "2 names" in md
    assert "Empty tables (0 rows): `tp_weights`." in md
    # Rows before 2015 are summed (2 + 1); the riders table has no "before" column.
    # Year columns run from the first year with data (from 2015 on) to the last.
    assert "| Table | Before 2015 | 2022 | 2023 | 2024 | No date |" in md
    assert "| `workouts` | 3 |  |  | 7 |  |" in md
    assert "| Table | 2022 | 2023 | 2024 | No date |" in md
    assert "| `gs_rider_crashes` | 2 | 1 |  |  |" in md
    assert "`cyclist_mass` (empty)" in md
    assert "| `workout_title` | varchar | 60% |  | 4 |  |  |" in md


def test_main_reports_config_error(monkeypatch, capsys):
    from velodrome.db import config

    for key in ("DB_HOST", "DB_PORT", "DB_NAME", "DB_AUTH", "DB_USER", "DB_PASSWORD"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(config, "load_dotenv", lambda *a, **k: False)
    assert inv.main(["--out", "unused.md"]) == 1
    assert capsys.readouterr().err.startswith("Config error: ")
