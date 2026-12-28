# API contract

**For:** everyone who builds or calls an endpoint of the new app.
**When:** before you start a backend or frontend task, and whenever a request or response has to change.

Every endpoint already exists and returns real data. A new one may start with made-up data, so frontend and backend can
work at the same time. The exact fields are in the code and on the docs page: run `python -m velodrome.api` and open
http://localhost:8000/docs.

## Endpoints

| Endpoint | What it gives | File in `src/velodrome/api/` | Real code |
|---|---|---|---|
| `GET /api/health` | API and database status | `health.py` | done |
| `POST /api/auth/login` | Token and user | `auth.py` | done |
| `GET /api/auth/me` | The signed-in user | `auth.py` | done |
| `POST /api/auth/signup` | Saves a request for an account (pending) | `auth.py` | done |
| `GET /api/teams` | Teams and their seasons | `roster.py` | done |
| `GET /api/riders` | Roster of a team and season | `roster.py` | done |
| `GET /api/metrics` | The 54 metrics: name, unit, summary types, last day with data | `metrics.py` | done |
| `POST /api/summary` | Values per rider and period, for every chart | `metrics.py` | done, except the questionnaire (#40) |
| `GET /api/power-benchmarks` | Benchmark levels, W and W/kg | `power_profile.py` | done |
| `GET /api/rider-classes` | Sprinter, climber and so on, for a roster | `power_profile.py` | done |
| `GET /api/power-filter` | Riders who reach a level | `power_profile.py` | done |
| `GET /api/pins`, `PUT` and `DELETE /api/pins/{rider_id}` | Pinned riders | `saved_items.py` | done |
| `GET`, `POST /api/views`, `PUT` and `DELETE /api/views/{view_id}` | Saved views | `saved_items.py` | done |
| `GET`, `POST /api/graphs`, `PUT` and `DELETE /api/graphs/{graph_id}` | The user's own graphs | `saved_items.py` | done |
| `GET /api/maps/locations`, `GET /api/maps/routes` | Last positions, routes of a day | `maps.py` | done |
| `GET /api/admin/users`, `PATCH /api/admin/users/{user_id}` | All accounts and requests; change a name, email or role | `admin_users.py` | done |
| `POST /api/admin/users/{user_id}/approve`, `/reject`, `/deactivate`, `/activate` | Decide a request; block an account or let it in again | `admin_users.py` | done |

## Rules for every endpoint

- **Missing is `null`, never 0.** Charts draw a gap for it. The seven ready-made daily line charts cross a gap
  of 1 to 7 days with a thin line, which is drawing only: the value stays `null`.
- **Units** are in the field name or in the metric. Watts and W/kg are separate metrics (`power_5s_w`, `power_5s_wkg`).
- **Dates** are `YYYY-MM-DD`, and `start_date` and `end_date` are both included. Times have no timezone. The browser formats them.
- **Weeks** start on Monday. A period is named by its first day.
- **`rider_id`** is `cyclists.cyclist_id`, never the TrainingPeaks id.
- **Lists in an address** repeat the name: `?rider_ids=1&rider_ids=2`. `W/kg` in an address must be encoded (`W%2Fkg`).
- **The user comes from the token**, sent as `Authorization: Bearer <token>`. No request carries a user id or a role,
  except an admin's under `/api/admin`.
  Every endpoint needs a token except login, sign-up and health.
- **Sign-up answers 202 once the request is saved,** and the same 202 when the email already has an account or a request;
  then nothing changes. It never says which. An admin decides on the Users page, or with
  `python -m velodrome.accounts.requests`.
  **Known limit, accepted for now:** signing up and then signing in with the same password does show it: 403 for a new
  email, 401 for a taken one. A pending user gets a clear message (checklist 1.6), and emails aren't verified.
- **Admins and coaches see everything. A guest can sign in** and read `/api/auth/me`, but every other request answers
  403. The role is read from the database on each request, so a change works at once.
- **Only admins may use `/api/admin`.** A coach or guest gets 403. A request (`pending`) can only be approved, which sets
  the role, or rejected, which deletes it. Other accounts are `active` or `inactive` and are never deleted. An inactive
  user can't sign in, and is signed out at the next request. **Known limit:** a token isn't cancelled, so activating the
  account within the token's 12 hours makes an old sign-in work again, also on a lost laptop. The last active admin can't be deactivated or lose the
  role (409). `PATCH` checks and changes only the fields that are sent.
- **Saved items are the user's own.** Another user's item answers 404, like one that doesn't exist.
- **Errors** are `{"detail": "One sentence."}`, which can be shown to the user:

  | Status | Meaning |
  |---|---|
  | 401 | Not signed in, or the session ended. Only an expired token answers "Session expired.": the web app looks for that text |
  | 403 | Signed in, but not allowed: a guest, or a coach under `/api/admin`. At login: the account is still pending, or deactivated |
  | 404 | No such item, or it belongs to someone else |
  | 409 | The name is already taken. Under `/api/admin`: not possible for this account now, or the email is taken |
  | 422 | The request breaks the contract. Here `detail` is FastAPI's list of problems, so show a general message instead. Only sign-up and a bad name or email in `PATCH /api/admin/users/{user_id}` answer a sentence: what to correct |
  | 429 | Too many failed logins, or too many sign-ups. `Retry-After` has the seconds to wait |
  | 501 | The metric is in the contract but not built yet: the questionnaire until #40. One such metric refuses the whole request, so ask for it separately |
  | 503 | The database is not available. At sign-up also: the server has no memory left to hash the password |

## How a chart gets its values

`POST /api/summary` works in two steps, like the old app:

1. `day_summary` turns the rides of one day into one value.
2. `period_summary` turns the days into a week, month, year or the whole range. Days without a value don't count.
   When it is left out, `sum` and `count` are summed, and `mean`, `max` and `min` stay the same.

The answer has one list of `periods`, and each result has exactly one value per period.

- **`count`** as `day_summary` is the number of rides with a value for the metric; as `period_summary`, the number of
  days with one.
- **`band`** is the lowest and highest ride of the period. For temperature, the coldest and hottest moment of its rides.
- **`top`** is the best days, highest first; of equal days, the earlier first. It is shorter when there are fewer days.

**Weight.** W/kg uses the rider's weight for that ride: the mean of the last three weigh-ins in the four weeks before,
else the latest one before it, else the ProCyclingStats weight (`uses_profile_weight` is then true). A rider without any
weight has `null`. In Python, take W/kg from `read_rides()` in `data/ride_values.py`; don't divide by a weight yourself.

- **`weight_kg`**: the weigh-ins, also on days without a ride. `count` and `band` are then about weigh-ins, not rides.
- **`ride_weight_kg`**: the weight that W/kg uses, for every ride, also those without power.
- **`uses_profile_weight`** is true when any ride behind the series used the ProCyclingStats weight, not only the best one.

| Chart | `granularity` | Series |
|---|---|---|
| Distance Trend | `day` | `distance_km`, day `sum` |
| Climb Trend | `day` | `elevation_gain_m`, day `sum` |
| Trainings Total | `range` | `distance_km`, day `sum`; `elevation_gain_m` and `tss`, day `max` |
| TSS Weekly Average | `week` | `tss`, day `mean` |
| Average Ride Temperature | `day` | `temperature_c`, day `mean`, `band` |
| Best Powers | `range` | `power_5s_w`, `power_5s_wkg` and the same for 1, 5 and 20 min, day `max` |
| Power 5s Sprint, 60s Surge, 5min, 20min | `day` | `power_5s_w` and `power_5s_wkg` (or the other duration), day `max`; `ride_weight_kg`, day `mean` |
| Team radar | `range` | the 10 radar durations, day `max` |
| One-rider radar | `day`, `week`, `month` or `year`, as chosen in the chart | the same, for one rider |
| "Top 3" in a user's graph | `range` | day `max`, `top: 3` |

**Benchmark levels.** `GET /api/power-benchmarks` gives the fixed table in `data/benchmarks.py`. In Python, import it from
there, for the rider classes (#32, the 75th percentile) and the power filter (#41) too. A rider reaches a level when the
value is above it, not equal to it.

**Power filter.** `GET /api/power-filter` compares the same values as the team radar, but over 3, 6 or 12 months, not
over the page's dates. They count back from today, or from 31 December of a past season. The answer has the period that
was used: always show it. An empty `rider_ids` means that nobody is above the level.

**Sum in a user's graph.** `GET /api/metrics` lists the `summaries` each metric allows. `sum` is there only when the
values add up: distance, climb, time, TSS, calories, energy, sleep hours and travel hours. Saving a graph that sums
another metric answers 422. This covers `day_summary` (`summary` in a bar total). The metrics of a graph share one
`period_summary`, so there `sum` is refused only when none of them adds up; a day `count` always does.
`POST /api/summary` accepts every combination.

To compare with an earlier period, send the request again with earlier dates.

## Building a real endpoint

1. Work in the file from the table. Keep the models and the address; replace the function's body.
2. Remove the sample data. Until then the answer carries the header `X-Sample-Data: true`, which comes from
   `Depends(sample_data)` on the file's router. If the file still has other samples, move it to those endpoints.
3. Move the endpoint's line from `tests/unit/test_api_contract.py` to its own tests.

The login and role check is already there: `api/app.py` adds `require_staff` to every module except `health` and `auth`,
and `require_admin` to `admin_users`.
Register a new module in that same group; `tests/unit/test_api_access.py` fails if a route is left open. If the answer
depends on the user, take `user: CurrentUser` (`api/deps.py`), filter the SQL by `user.id`, and test it with two users.

Domain rules and SQL that others can use go in `src/velodrome/data/`. API files don't import from each other; what
they share is in `contract.py`.

**Never release while an endpoint still returns sample data.**

## Using it in the frontend

`frontend/src/api-types.ts` is generated from the contract. Don't edit it, and don't write these types by hand:

```ts
import type { components } from './api-types'

type Rider = components['schemas']['Rider']
```

Add new requests to `frontend/src/api.ts`, never call `fetch` elsewhere: that file adds the login token, and shows the
login page when the server refuses it.

## Changing the contract

Agree the change first with whoever builds the other side. Then, in one pull request:

```powershell
python -m velodrome.api.openapi        # writes frontend/openapi.json
cd frontend; npm run api-types         # writes frontend/src/api-types.ts
```

Commit both files. If they are missing or out of date, CI fails. That is on purpose: the contract can't change unnoticed.
If two branches conflict in them, don't merge by hand: resolve the Python files and run both commands again.
