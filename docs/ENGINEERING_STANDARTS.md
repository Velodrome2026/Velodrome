# Engineering standards

**For:** everyone who writes or reviews code in this repo, people and agents alike.
**When:** read it before your first change, and check the relevant section before each review.

Sections 1 and 2 are the rules the team commits to. Sections 3 to 5 describe the conventions the code follows today (checked against the code on 19 Nov 2026): where the code is mixed, the majority pattern is the rule, and the known exceptions are in [section 7](#7-known-deviations). New code follows the rules. Old code is fixed when a change touches it, never in an unrelated pull request.

Other rules live elsewhere and win on their own ground:

- Project rules, git workflow, environments: [CLAUDE.md](../CLAUDE.md) and the [README](../README.md#how-we-work).
- What the data means and how to query it: the [velodrome-data skill](../.claude/skills/velodrome-data/SKILL.md).
- UI tokens, layout and chart rules: [design/design-system.md](design/design-system.md).

## 1. Principles

### YAGNI: build only what a current requirement needs

- **No abstraction without a second user.** Don't add a base class, a registry, a plugin point or a config option "for later". Extract shared code when a second caller needs it, not before.
- **No speculative endpoints, columns, charts or settings.** The old system had 36 tables (10 of them empty) and about 21 charts that nobody could account for. Add one only when a page or a person needs it.
- **No new dependency for something a few lines can do.** The backend has no pandas or numpy: `statistics`, `Counter` and a small `percentile` cover what is needed (`src/velodrome/data/power.py`). A new dependency needs a reason in the pull request.
- **Delete dead code in the same change that makes it dead.**

### SOLID, applied to this codebase

- **One responsibility per unit.** SQL text, HTTP handling and domain rules live in separate functions. In the backend that is the split between `*_SQL` constants, endpoints and `build_*` functions; in the frontend, between `api.ts`, page components and pure modules.
- **Shared rules live in one place.** Rides always come through `clean_rides_cte()`, rosters through `team_roster_sql()`, thresholds from `data/rules.py`, formatting through `lib/format.ts`. A rule changes in that one place, and every caller picks it up.
- **Depend on injected boundaries, not on globals.** Endpoints receive their connection from `Depends(get_connection)`, which tests override. Pure functions take rows and return values, so they need no database. The frontend reaches the API only through `api.ts`. An interface exists only at a real boundary (the database, the API); nothing inside is abstracted "in case".
- **Keep interfaces narrow.** A function or component takes what it renders or computes plus the user's selection, nothing global.
- **Substitutes behave like the real thing.** A fake connection in a test returns rows shaped exactly like the real query's rows, so a passing unit test also holds on SQL Server.

### Other principles

- **Missing is not zero.** A missing measurement is `None`/`null` and shows as "No data" or a dash. Zero is a real value, used only for counts and totals.
- **Read-only by default.** Version 1 only reads: `get_connection()` always rolls back. Any write path needs a plan and a review.
- **Privacy in code.** Never send birth dates. Hide GPS near the start and end of a ride (`api/ride.py`). Never take MIN/MAX of ids, text or birth dates in reports (`db/inventory.py`). Never log passwords, tokens or connection strings.

## 2. How we work on code

Git workflow, review and merge rules are in CLAUDE.md and the README. These rules add to them:

- **Plan first for non-trivial work.** A change is non-trivial if it adds a dependency, or changes an API, a schema, a shared component or the deploy. Plans go where CLAUDE.md says (`docs/plans/<slug>-plan.md` or `.html`, with a Testing section).
- **Verify before calling it done.** Run the checks for what you touched, and put the commands and results in the pull request.

  | Touched | Run |
  |---|---|
  | Python | `pytest`, plus `pytest -m integration` with a local database for SQL or endpoint changes |
  | Frontend | `cd frontend; npm run check; npm test`, plus `npm run build` for dependency or config changes |
  | Both | both of the above |

- **Agent review before human review.** For non-trivial changes, have a subagent review the diff before the pull request is opened. Give it the diff and the relevant docs, not your conclusions. Check each finding yourself before acting on it. Say in the pull request that this was done.
- **Tests come with the change.** New behaviour gets a test, and a bug fix gets a test that fails without the fix.
- **No emojis** in code, comments, logs or commit messages.

## 3. Python backend

### Layout and dependency direction

| Package | Holds | May import |
|---|---|---|
| `velodrome/db/` | Config from the environment, engine, connection tools (`check`, `inventory`) | nothing else from `velodrome` |
| `velodrome/data/` | Domain rules: pure functions, dataclasses, SQL fragment builders (`rules.py`, `identity.py`), season rules (`seasons.py`), reviewed CSV mappings | `teams`, other `data` modules |
| `velodrome/api/` | One module per resource, each with its own `router` | `data`, `db`, `teams`, `api/deps.py` |
| `velodrome/teams.py` | Team ids and roles | nothing |

- `db` is a leaf. `data` does not import `db` or `api`.
- API modules don't import from each other. Code that two modules need moves to `data/`.

### API modules

- **Order inside a module:** response models, then `*_SQL = text(...)` constants, then pure `build_*` shaping functions, then endpoints. Labelling the parts (`# --- Response models`, `# --- Queries`, `# --- Shaping (pure, unit-tested)`, `# --- Endpoints`) as in `api/rider.py` is recommended for modules with more than one endpoint.
- **Docstrings.** The module docstring starts with the route: `"""GET /api/riders/{id}/wellness: ..."""`.
- **Endpoints hold no domain rules.** They validate the selection, run the queries and pass the rows to a `build_*` function. Shaping functions are pure and unit-tested.
- **Router.** Each module has `APIRouter(prefix=..., tags=[...])` and is registered in `api/app.py`.
- **Connection.** Every endpoint takes `conn: Annotated[Connection, Depends(get_connection)]`.
- **Parameters.** Use `Annotated` with `Path`/`Query` limits and a `description`, for example `Path(ge=1, ...)` for ids and `Query(ge=1990, le=2100)` for a season.
- **Responses.** Always a Pydantic `BaseModel`. Set `response_model=`, a return type annotation and a `summary=`. Put each field's unit or scale in a trailing comment (`# 0-1 share`, `# W/kg`).
- **URLs.**
  - Everything sits under `/api`.
  - Paths are lowercase kebab-case (`/power-curve`) and collections are plural nouns.
  - Path parameters are named `{rider_id}` and `{ride_id}`.
  - The season is a query parameter, `?season=`, except where it identifies the resource (`/races/{season}/{slug}`).
- **Errors.**
  - Not found: `HTTPException(status_code=404, detail="<One sentence ending in a period.>")`.
  - Bad input: 422, from FastAPI's validation where possible.
  - Database and config failures: turned into 503 by the app's handlers. The database's message is logged and never sent to the client.

### SQL

- **Raw `sqlalchemy.text()` only, no ORM.** Queries are module constants in triple-quoted strings.
- **Style.**
  - Upper-case keywords.
  - A `dbo.` prefix on every table.
  - Explicit `AS`, with short aliases (`w`, `r`, `ct`).
  - Odd column names in brackets (`[IF]`).
- **Shared fragments, always.**
  - Rides: `WITH rides AS ({clean_rides_cte("<where on alias w>")})`.
  - Roster: `FROM ({team_roster_sql()}) AS ct`.
  - A rider's team in a season and the weeks of a season: `season_roles()` and `season_weeks()` from `data/seasons.py`.
  - Team names: `team_name_sql("t")` from `teams.py`, never `t.team_name`. It shows the names the team uses now (`DISPLAY_NAMES`), not old ones kept in the database.
  - Thresholds: constants from `data/rules.py`.
  - Never re-write a cleaning rule inline.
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
- **Rounding** happens where the value is presented, normally the API layer. `data/` rounds only where the domain defines the value that way (ranks, integer scores).
- **Datetimes are naive** throughout the API, and the API returns naive ISO strings. Do not mix in timezone-aware values without a plan.

### Code style

- **`from __future__ import annotations`** at the top of every module.
- **Full type hints** in `src/`.
  - Use modern syntax: `X | None`, built-in generics with their parameters (`list[int]`), `collections.abc` types, and `Literal` aliases for fixed sets.
  - A `# type: ignore` carries the error code and, where it isn't obvious, a reason.
- **Dataclasses.** Prefer `frozen=True`; use a mutable dataclass only when the object is built up in steps. Pydantic is used only in `api/`.
- **Naming.**
  - snake_case for names, UPPER_SNAKE for constants (with a comment giving the unit or reason), `_private` for helpers.
  - Shaping functions are called `build_*`, and endpoints are named after their resource.
  - Python names may be cleaner than database names. Database names stay as they are in SQL.
- **Docstrings.**
  - Every module has one. Data modules say what was found in the data, with the date (`Found in the data (2026-11-10):`).
  - Function docstrings are short plain-English sentences, written when the name isn't enough. No `Args:` sections.
  - Mark code with single backticks.
- **Comments** explain why, not what.
- **Imports** come in three groups: standard library, third-party, `velodrome`. Imports go at the top of the module, not inside functions.
- **Line length:** at most 120 characters.

### Configuration, logging and CLI tools

- **Environment variables** are read only in `db/config.py`, plus `WEB_DIST_DIR` in `api/app.py`.
  - Add a new variable to `.env.example` with a comment.
  - A missing variable raises one `ConfigError` that lists every missing name.
- **Secrets.** Keep secrets out of `repr` (`field(repr=False)`), out of `describe()` and out of error messages. Test that they stay out (`tests/unit/test_config.py`).
- **Logging.** Use `logging.getLogger(__name__)` with `%s` formatting. Errors go on one line, without connection strings.
- **CLI tools.**
  - Run with `python -m velodrome.<pkg>.<tool>`, using the `main(argv) -> int` and `sys.exit(main())` pattern.
  - Results go to stdout; progress and errors go to stderr.
  - Exit code 1 on error.
  - Tools that only read end with `conn.rollback()`.

## 4. TypeScript frontend

### Layout

| Path | Holds |
|---|---|
| `src/api.ts` | Every API call and response type. Nothing else calls `fetch`. |
| `src/components/` | Shared UI: `X.tsx` + `X.module.css`, exported through `index.ts`. Import from the barrel. |
| `src/charts/` | The `Chart` wrapper and the token-based theme |
| `src/layout/` | App frame, menu data (`nav.tsx`), page titles |
| `src/lib/` | Hooks and formatting used across pages (`useApi`, `format`) |
| `src/design/` | `tokens.css` and `base.css`, imported once in `main.tsx` |
| `src/pages/<feature>/` | `<Name>Page.tsx`, its CSS module, pure modules and tests |

**How a page is split:**

- **Page component.** Reads route and search parameters, loads the page's data, lays out Panels. Small helpers used only by that page stay as local functions in the page file.
- **Pure modules** next to it hold the derived data, the chart builder `xxxOption(..., t: ChartTokens)` and the screen-reader sentence `xxxSummary(...)`. They have no React and no `fetch`, and they get unit tests. Name them after the domain (`trainingLoad.ts`); a module holding only chart builders may be called `charts.ts`.
- **Panel components** (`<Topic>Panel.tsx`) are the pattern for a page with several independent sections (`pages/rider/`): each fetches its own data with `useApi`, memoises its chart option, and returns `<Panel><DataState>...</DataState></Panel>`.

### Components and styling

- **Components.**
  - Write function declarations with named exports: `export function X(...)`. `App` is the only default export.
  - Type props with `type`, never `interface`: `type Props = {...}` for several props, inline for one or two.
  - Use defaults by destructuring. Give a prop a `/** */` comment when its name and type aren't enough.
  - Put a one-line `/** */` comment above each component.
- **File names.** PascalCase for components, camelCase for modules. Pages are named `<Name>Page.tsx`.
- **CSS Modules.**
  - Import as `import styles from './X.module.css'`, as the last import. Class names are camelCase.
  - Express variants and states with `data-*` attributes (`Button`, `Stat`); a conditional class is acceptable for a single on/off flag. Use `|| undefined` to drop an absent attribute.
- **Design tokens.** The design system's rule applies: colours, sizes, spacing, radii and durations come from `var(--token)`; a missing value gets a token. The code's current exceptions are listed in section 7.
- **Use the shared components** (`Button`, `DataTable`, `Panel`, `Stat`, `Select`, `DataState`) instead of native controls or hand-built tables.

### Data fetching and states

- **New endpoints in `api.ts`.**
  - Add the response `type` that mirrors the backend model: snake_case fields, `T | null` for nullable ones, and string unions instead of enums.
  - Add the fetcher as `export const getX = (..., signal?: AbortSignal) => getJson<T>(url, signal)`.
  - Encode query values with `encodeURIComponent`.
- **Loading.** Load with `useApi(key, load, isEmpty?)`, using keys like `'name:param:param'`. Pass `isEmpty` when the result can be empty (lists, seasons), so "no data" is a state and not a branch inside the page. A single entity that either exists or 404s needs no `isEmpty`.
- **States.** Always show loading, error, empty and ready with `DataState`, using a fixed `height`, `emptyTitle`/`emptyText`, `errorText` and `onRetry`. At page level, return early while the main data loads:

  ```tsx
  if (profile.status !== 'ready' || !profile.data) {
    return (
      <DataState status={profile.status === 'ready' ? 'empty' : profile.status} height={320} errorText={profile.error} onRetry={profile.retry}>
        {null}
      </DataState>
    )
  }
  ```

- **Missing values.** Render missing values through `lib/format.ts`; its formatters return a dash for `null`, and `Stat` shows "No data". Prefer a formatter over writing the dash by hand.
- **Empty columns.** A column that is empty for the whole selection is dropped, and the panel description names it.
- **URL state.** Filters live in search parameters, written with `{ replace: true }`, and default values are removed from the URL. Use `useUrlFilters()` from `lib/useUrlFilters.ts`.

### Charts

- **Library.** ECharts through the `Chart` wrapper only. Register new chart types in `Chart.tsx`.
- **Every chart has a summary.** It needs a `summary` sentence, which becomes the `aria-label`. Memoise the option: `useMemo(() => (data ? xOption(data, tokens) : null), [data, tokens])`.
- **Option builders** are pure functions that take their data, the user's selection (unit, measure) and `ChartTokens`. Colours come only from the tokens (`t.series[i]`, `t.metricFitness`).
- **Several measures** go in stacked grids with a linked axis pointer, never on twin y-axes (design system).
- **Tooltips** are built with `tooltipTitle` and `tooltipRow` from `charts/tooltip.ts`.
- **Text from team forms** that goes into tooltip HTML passes through `escapeHtml`.

### Formatting and accessibility

- **Formatting.** Format numbers, percentages, dates, durations and gaps with `lib/format.ts` (`en-GB`). Use `plural()` for counts and `formatPercent()` for 0-1 shares. Add a missing formatter to `lib/format.ts` rather than formatting inline.
- **Page structure.** One `<h1>` per page, from the top bar. Each Panel is a `<section>` with an `<h2>`. A chart is `role="img"` with a summary, and a table is its keyboard alternative.
- **Controls and colour.** Every control has a label. Never use colour alone: add visually hidden words to arrows and colour cues. Decorative SVGs are `aria-hidden`.
- **TypeScript.**
  - No `any`, no `enum` (the config enforces `erasableSyntaxOnly`), no `@ts-` comments.
  - Use `import type` for types.
  - Avoid `!`, except the `value!` inside a `useApi` loader whose key is `null` until the value exists.
- **Code style** follows the existing files, because no formatter is configured: no semicolons, single quotes, 2-space indent, trailing commas. There is no line-length limit until a formatter is adopted (section 6).

## 5. Tests

### Python

- **Folders.** `tests/unit/` runs by default. `tests/integration/` needs a database and is marked with `pytestmark = pytest.mark.integration`. Integration tests skip, never fail, when no database or table exists.
- **Shaping.** Unit-test the pure `build_*` and `data` functions with dict rows from a factory (`row(**over)` returning `base | over`).
- **Endpoints.** Test endpoints through `TestClient`, overriding `get_connection` with a fake that returns rows shaped like the real query's rows.
- **Edge cases to cover:** empty season, `None` vs 0, 404 and 422, and secrets not leaking.
- **Names** are behaviour sentences: `test_rider_who_moved_team_mid_season_is_one_rider_on_the_later_team`.

### Frontend

- **Stack.** Vitest with Testing Library. Test files sit next to the code: `*.test.ts` for pure modules, `*.test.tsx` for components and pages.
- **Pure modules** get direct unit tests.
- **Pages** are tested through the fetch boundary: `vi.stubGlobal('fetch', ...)`, routing on the URL path and returning `Response.json(fixture)`. Never mock `api.ts`. Mocking `Chart` with `vi.mock` is fine when the chart isn't what the test is about.
- **Fixtures** are typed with the API types.
- **Queries and interactions.** Query UI by role and label. Test ids are for the test harness's own probe elements (current location, page title), not for UI. Use `userEvent.setup()` for interactions.
- **Names** are plain-English behaviour sentences.

## 6. Tooling decisions still open

Nothing below is enforced yet. Each item needs a team decision and its own pull request.

1. **Python linting and formatting.** The code contains `# noqa`, `# fmt: skip` and `# type: ignore` comments, but no tool is configured. Proposal: add ruff (lint and format, line length 120) and run it in CI. Decide whether to add mypy.
2. **Frontend formatting and line length.** No formatter is configured and lines run up to 439 characters. Proposal: adopt a formatter matching today's style, with a line limit, so the style no longer depends on habit.
3. **Alembic.** CLAUDE.md says schema changes go through Alembic, but it is not a dependency yet. Add it with the first migration.
4. **Small checks:** `pyproject.toml` lists `httpx2>=2` as the TestClient dependency (is `httpx` meant?), and `tsconfig.app.json` relies on the TypeScript default for `strict` rather than setting it.

## 7. Known deviations

Counts are from 19 Nov 2026 and will drift. Fix these when you touch the code; don't copy them into new code.

### Backend

- **Section labels** exist only in `api/rider.py` and `api/riders.py`; the other 10 resource modules have none, and `data_quality.py` is organised by topic.
- **SQL and shaping in one function:** `data_quality.build(conn)`, `races.load_results(conn, ...)`, and the `compare` endpoint (`api/compare.py:169-225`), which holds about 55 lines of logic.
- **Unused constant.** `OUR_TEAMS` is defined and never used in 6 API modules (`ride.py`, `rider.py`, `riders.py`, `power_curve.py`, `training_load.py`, `wellness.py`).
- **Duplicated code across API modules:**
  - `SPELLS_SQL` (6 copies, plus a richer version in `rider.py`);
  - the `RiderId` alias (6 copies);
  - `spellings_of` (2 copies);
  - rounding helpers `_r`/`_f` (4 copies);
  - name clean-up `" ".join(str(x).split())` (10 places in `api/`, 18 in all);
  - the season parameters dictionary (10 places).
- **Rules bypassed:**
  - `power_curve._weights_for` puts an id list into SQL with `str.format` instead of an expanding bind.
  - `ride.py` hard-codes value ranges in `POINTS_SQL` instead of using `rules.py`.
  - `api/races.py:236-252` parameters have no `description`.
- **Module boundaries crossed:**
  - `compare.py` imports SQL constants, builders and private helpers from other API modules and calls their endpoints.
  - `_one_line` from `db.check` is imported by `api/app.py` and `data/match_names.py`.
  - `data/match_names.py` imports `db`.
  - `data_quality.py` keeps a module-level `_cache` assigned with `global`, and has `import csv` inside a function.
- **Style:**
  - Some rows are read by position (`r[0]`), about 7 places in `api/`.
  - `data/races.clean_result` returns a `dict` instead of a dataclass.
  - 11 of 16 dataclasses are mutable, including value records (`NameRow`, `Spelling`, `Match`, `CoachWeek`, `Report`).
  - Rounding inside `data/`: `races.py`, `questionnaire.py`, `health.py`.
  - Bare `list`/`tuple` annotations in `api/questionnaire.py` and `api/races.py`; `# type: ignore` without a reason in `api/rider_health.py` and `data/health.py`.
  - `from __future__` is missing in `data/rules.py`.
  - 24 files have lines over 120 characters.
  - `db/check.py` does not roll back; `api/__main__.py`'s `main` returns `None`.
- **Tests.** The fake database classes are copied into 5 test files. Move them to a shared unit `conftest.py`.

### Frontend

- **Not-found handling.** `useApi` keeps only the error message, so pages detect "not found" by matching backend text (`RiderPage.tsx:159`, `RidePage.tsx:105`, `RacePage.tsx:47`). Fix: expose `ApiError.status` from `useApi` and check for 404.
- **Duplicated code:**
  - the search-parameter `update()` helper (3 copies; use `useUrlFilters()`);
  - tooltip HTML helpers across the chart modules (use `charts/tooltip.ts`);
  - `durationLabel` (3 copies);
  - percentage formatting (6 places; use `formatPercent()`);
  - hand-written plurals;
  - `formatDate` in `ConnectionStatus`;
  - the test router harness (5 copies).
- **Shared components bypassed:**
  - a native `<button>` in `ComparePage`;
  - hand-built tables in `ComparePage` and `DataQualityPage`;
  - `ConnectionStatus` doesn't use `useApi`.
- **Hand-written dashes** (13 places outside `format.ts`, for example `compare.ts`, `wellness.ts`, `HealthPanel.tsx`, `Stat.tsx`).
- **CSS Modules:**
  - shared modules named after one page (`RiderPage.module.css`, `Races.module.css`, `PlaceholderPage.module.css` used by `NotFoundPage`);
  - `.page` copied into 7 files, `.toolbar` and `.note` into 5;
  - `.muted` and `.dim` used for the same colour;
  - conditional classes instead of `data-*` in `Panel.tsx`, `results.tsx`, `RacesPage.tsx`, `PowerCurvePanel.tsx`.
- **Raw values instead of tokens** (the design system says never):
  - `border-radius: 999px` in `ComparePage.module.css` (use `--radius-full`);
  - `6px` radius as a string in `charts/theme.ts`;
  - animation durations in seconds in `Button.module.css` and `States.module.css`;
  - breakpoints 1100px and 1280px, besides the design system's 768px. Custom properties don't work in `@media`, so these need a documented list rather than tokens.
- **Mixed patterns:**
  - Emptiness is sometimes computed inline instead of through `isEmpty` (`PowerCurvePanel.tsx`, `ComparePage.tsx`, `RiderPage.tsx:127`).
  - `RacesPage.tsx:78` always writes `season` to the URL, including the default.
  - Month labels sometimes pass `timeZone: 'UTC'` and sometimes don't.
  - `RidersPage.test.tsx:62` builds `new Response(JSON.stringify(...))` instead of `Response.json`.
- **Naming and drift:**
  - Page test files are named after the feature in some places (`Compare.test.tsx`) and after the page in others (`RiderPage.test.tsx`).
  - `pages/design/charts.ts` has its own chart builders, separate from the real ones, so `/design` doesn't show production charts.
  - 43 files have lines over 120 characters (see section 6).
