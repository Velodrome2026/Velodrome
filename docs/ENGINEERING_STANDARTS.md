# Engineering standards

**For:** everyone who writes or reviews code in this repo, people and agents alike.
**When:** read it before your first change, and check the relevant section before each review.

Sections 1 and 2 are the rules the team commits to. Sections 3 and 4 describe the conventions the Python code follows. Where the code is mixed, the majority pattern is the rule, and the known exceptions are in [section 6](#6-known-deviations). New code follows the rules. Old code is fixed when a change touches it, never in an unrelated pull request.

This file was trimmed on 2026-12-24, when the first version of the new app (API and web app) was removed to restart from zero. Its API and frontend conventions are in this file at the git tag `archive/app-v1-2026-12-24`, for reference until the new app has its own.

Other rules live elsewhere and win on their own ground:

- Project rules, git workflow, environments: [CLAUDE.md](../CLAUDE.md) and the [README](../README.md#how-we-work).
- What the data means and how to query it: the [velodrome-data skill](../.claude/skills/velodrome-data/SKILL.md).

## 1. Principles

### YAGNI: build only what a current requirement needs

- **No abstraction without a second user.** Don't add a base class, a registry, a plugin point or a config option "for later". Extract shared code when a second caller needs it, not before.
- **No speculative endpoints, columns, charts or settings.** The old system had 36 tables (10 of them empty) and about 21 charts that nobody could account for. Add one only when a page or a person needs it.
- **No new dependency for something a few lines can do.** A new dependency needs a reason in the pull request.
- **Delete dead code in the same change that makes it dead.**

### SOLID, applied to this codebase

- **One responsibility per unit.** SQL text, I/O and domain rules live in separate functions: `*_SQL` constants, functions that run them, and pure functions that shape the rows.
- **Shared rules live in one place.** Rosters come through `team_roster_sql()`, team-form names through `name_map()`, and the ride-cleaning rules are the ones in the velodrome-data skill. A rule changes in that one place, and every caller picks it up.
- **Depend on injected boundaries, not on globals.** Functions that need the database take a connection or engine as a parameter, so tests can pass a fake. Pure functions take rows and return values, so they need no database. An interface exists only at a real boundary (the database, TrainingPeaks); nothing inside is abstracted "in case".
- **Keep interfaces narrow.** A function takes what it computes plus the caller's selection, nothing global.
- **Substitutes behave like the real thing.** A fake connection in a test returns rows shaped exactly like the real query's rows, and a fake TrainingPeaks response is a recorded or realistic one (`tests/fixtures/tp/`), so a passing unit test also holds for real.

### Other principles

- **Missing is not zero.** A missing measurement is `None`/`null` and shows as "No data" or a dash. Zero is a real value, used only for counts and totals.
- **Writes need a plan and a review.** Tools that only read end with `conn.rollback()`. Besides migrations, only these write to the database:
  - the importer, which inserts or updates on `workout_tp_id`;
  - the login route (`api/auth.py`), which only replaces an old hash in `users.password` with an Argon2id hash of the same password;
  - the sign-up route (`api/auth.py`), which only adds a pending guest to `users`;
  - `accounts/requests.py`, the admin's command, which approves or deletes pending rows in `users` and never touches an
    active account;
  - the admin's routes (`api/admin_users.py`, through `accounts/requests.py` and `accounts/manage.py`), which decide
    requests and change the name, email, role and status in `users`, never a password;
  - the saved-item routes (`api/saved_items.py`), which change only the signed-in user's rows in `user_pinned_cyclists`, `user_views` and `user_charts`;
  - `accounts/seed.py`, which writes test users to a local database only.

  API routes read through `ReadConnection` (`api/deps.py`), which never commits, limits how many run at once and stops a query after 30 seconds. A route that writes asks for `Transaction`.
- **Privacy in code.** Never send birth dates. Never take MIN/MAX of ids, text or birth dates in reports (`db/inventory.py`). Never log passwords, tokens or connection strings. Routes are shown in full, start and end included ([acceptance checklist](acceptance-checklist.md), line 9.2, decided 2026-12-24), so GPS must only reach signed-in users who may see rider data (#24).

## 2. How we work on code

Git workflow, review and merge rules are in CLAUDE.md and the README. These rules add to them:

- **Plan first for non-trivial work.** A change is non-trivial if it adds a dependency, or changes an interface, a schema or the deploy. Plans go where CLAUDE.md says (`docs/plans/<slug>-plan.md` or `.html`, with a Testing section).
- **Verify before calling it done.** Run `pytest`, plus `pytest -m integration` with a local database for SQL or importer changes. Put the commands and results in the pull request.
- **Agent review before human review.** For non-trivial changes, have a subagent review the diff before the pull request is opened. Give it the diff and the relevant docs, not your conclusions. Check each finding yourself before acting on it. Say in the pull request that this was done.
- **Tests come with the change.** New behaviour gets a test, and a bug fix gets a test that fails without the fix.
- **No emojis** in code, comments, logs or commit messages.

## 3. Python code

### Layout and dependency direction

| Package | Holds | May import |
|---|---|---|
| `velodrome/db/` | Config from the environment, engine, connection tools (`check`, `inventory`, `migrate`) | nothing else from `velodrome` |
| `velodrome/data/` | Domain rules: pure functions, dataclasses, SQL fragment builders (`identity.py`), reviewed CSV mappings | `teams`, other `data` modules |
| `velodrome/accounts/` | Password hashing, login tokens, the limits on failed logins and sign-ups, reading accounts, requests for an account and the command that decides them, what an admin changes in accounts, saved items (pins, views, graphs), the local-only seed command for test users | `db` |
| `velodrome/api/` | The FastAPI app: one module per resource, each with its own `router`, registered in `api/app.py` | `accounts`, `data`, `db`, `teams`, `api/deps.py` |
| `velodrome/importer/` | The TrainingPeaks import: client, token, mapping, loading, run log | `db`, `data`, `teams` |
| `velodrome/migrations/` | Alembic environment and revisions | `db` |
| `velodrome/teams.py` | Team ids and roles | nothing |

- `db` is a leaf. `data` does not import `importer`.
- API modules don't import from each other. Types they share are in `api/contract.py` ([api-contract.md](api-contract.md)).

### SQL

- **Raw `sqlalchemy.text()` only, no ORM.** Queries are module constants in triple-quoted strings.
- **Style.**
  - Upper-case keywords.
  - A `dbo.` prefix on every table.
  - Explicit `AS`, with short aliases (`w`, `r`, `ct`).
  - Odd column names in brackets (`[IF]`).
- **Shared fragments, always.**
  - Roster: `FROM ({team_roster_sql()}) AS ct`.
  - Rides: apply the cleaning rules from the velodrome-data skill; never re-invent one inline differently.
- **Binding.**
  - User values are always named binds (`:rider_id`, `:start`), passed as a dict.
  - Lists use `bindparam("x", expanding=True)`.
  - Only constants may be put into SQL text with an f-string: team ids through `sql_id_list()`, and identifiers from code. Never user input.
- **Dates.**
  - Ranges are half-open: `>= :start AND < :end`.
  - A season is a calendar year: `datetime(season, 1, 1)` up to `datetime(season + 1, 1, 1)`.
  - Weeks start on Monday.
- **Rows.** Read rows with `.mappings()` and access columns by name, not by position.
- **T-SQL.** Follow the skill's dialect notes: `TOP`, no aggregate over a subquery, `PERCENTILE_CONT` as a window function only.

### Data and units

- **Missing measurements.** A missing or impossible measurement becomes `None`. Do it in SQL with `CASE WHEN <in range> THEN x END`, or in Python when reading. In team-form columns, 0 means "not filled".
- **Zeros.** Counts and totals may be 0, deliberately. A share with nothing to divide by is `None`.
- **Units.** A new field whose unit isn't obvious carries it in its name: `distance_km`, `elevation_m`, `weight_kg`, `speed_kmh`, `temperature_c`, `left_pct`, `p50_wkg`. Convert units in SQL. Document a scale (0-1, 0-100, 0-10) next to the field.
- **Rounding** happens where the value is presented. `data/` rounds only where the domain defines the value that way (ranks, integer scores).
- **Datetimes are naive** throughout. Do not mix in timezone-aware values without a plan.

### Code style

- **`from __future__ import annotations`** at the top of every module.
- **Full type hints** in `src/`.
  - Use modern syntax: `X | None`, built-in generics with their parameters (`list[int]`), `collections.abc` types, and `Literal` aliases for fixed sets.
  - A `# type: ignore` carries the error code and, where it isn't obvious, a reason.
- **Dataclasses.** Prefer `frozen=True`; use a mutable dataclass only when the object is built up in steps.
- **Naming.**
  - snake_case for names, UPPER_SNAKE for constants (with a comment giving the unit or reason), `_private` for helpers.
  - Pure functions that shape rows are called `build_*`.
  - Python names may be cleaner than database names. Database names stay as they are in SQL.
- **Docstrings.**
  - Every module has one. Data modules say what was found in the data, with the date (`Found in the data (2026-11-10):`).
  - Function docstrings are short plain-English sentences, written when the name isn't enough. No `Args:` sections.
  - Mark code with single backticks.
- **Comments** explain why, not what.
- **Imports** come in three groups: standard library, third-party, `velodrome`. Imports go at the top of the module, not inside functions.
- **Line length:** at most 120 characters.

### Configuration, logging and CLI tools

- **Environment variables** are read only in `db/config.py`, `accounts/config.py` and the importer's settings (`importer/config.py`, `importer/__main__.py`), plus `WEB_DIST_DIR` in `api/app.py`.
  - Add a new variable to `.env.example` with a comment.
  - A missing variable raises one `ConfigError` that lists every missing name.
- **Secrets.** Keep secrets out of `repr` (`field(repr=False)`), out of `describe()` and out of error messages. Test that they stay out (`tests/unit/test_config.py`).
- **Logging.** Use `logging.getLogger(__name__)` with `%s` formatting. Errors go on one line, without connection strings.
- **CLI tools.**
  - Run with `python -m velodrome.<pkg>.<tool>`, using the `main(argv) -> int` and `sys.exit(main())` pattern.
  - Results go to stdout; progress and errors go to stderr.
  - Exit code 1 on error.
  - Tools that only read end with `conn.rollback()`.

## 4. Tests

- **Folders.** `tests/unit/` runs by default. `tests/integration/` needs a database and is marked with `pytestmark = pytest.mark.integration`. Integration tests skip, never fail, when no database or table exists.
- **Pure functions.** Unit-test the pure `build_*` and `data` functions with dict rows from a factory (`row(**over)` returning `base | over`).
- **TrainingPeaks.** Never call TrainingPeaks from a test: use the responses in `tests/fixtures/tp/` (see CLAUDE.md on live calls).
- **Edge cases to cover:** empty season, `None` vs 0, and secrets not leaking.
- **Names** are behaviour sentences: `test_rider_who_moved_team_mid_season_is_one_rider_on_the_later_team`.

## 5. Tooling decisions still open

Nothing below is enforced yet. Each item needs a team decision and its own pull request.

1. **Python linting and formatting.** The code contains `# noqa`, `# fmt: skip` and `# type: ignore` comments, but no tool is configured. Proposal: add ruff (lint and format, line length 120) and run it in CI. Decide whether to add mypy.
2. **Small check:** `pyproject.toml` depends on `httpx2>=2` (imported as `httpx2` by the importer). Confirm it is the intended package rather than `httpx`.

## 6. Known deviations

Fix these when you touch the code; don't copy them into new code.

- **Module boundaries crossed:** `data/match_names.py` imports `db`.
- **Mutable dataclasses** used as value records, for example in `data/names.py`. Make them `frozen=True` when you touch them.
- **`db/check.py` does not roll back.**
- **Line length:** some files have lines over 120 characters.
