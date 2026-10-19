# Velodrome old system: map of what exists

This is a structured inventory of everything that exists in the old Velodrome system today, what each part does, and its status. The detailed findings and how they were found are in [old-system-review.md](old-system-review.md).

**Sources examined (19 Oct 2026, read-only):**
- the 2022 code and June 2022 database dump
- the production code (`velodrome-master`, `velodrome-client`)
- the compiled `fastapi_service`
- the Apache install that runs today (C:\Apache24) and the Apache logs from Mar 2021 to Nov 2025
- row counts, columns and date ranges from `NewVelodromeDatabase`
- the 2025 paper

**Status key:**

| Mark | Meaning |
|---|---|
| ✅ | Works |
| ⚠️ | Works, with problems |
| ❌ | Broken |
| ➖ | Exists but empty or unused |
| ❓ | Not verified |

---

## 1. The system at a glance

Velodrome is a web app for the Israel Premier Tech coaching staff. It collects rider data from TrainingPeaks, a team Google Sheet and ProCyclingStats, stores it in SQL Server, and lets coaches compare riders on configurable charts.

```
TrainingPeaks API ─┐
Team Google Sheet ─┼─> collector scripts (run by hand) ─> SQL Server (NewVelodromeDatabase)
ProCyclingStats  ──┘                                            │
                                                                ▼
Browser (React app) <── raw workout rows ── Flask API (via Apache mod_wsgi)
  └─ all aggregation and charting happens in the browser
```

**Current state:** the site returns **500 Internal Server Error** on every page (see section 10). There is **no AI component** of any kind (section 11).

---

## 2. Infrastructure

| Item | What exists | Status |
|---|---|---|
| Server | University Windows VM, 132.73.84.222, reachable only over BGU VPN. Public ports 80, 443 and 3389 are open. | ✅ |
| Web server | Apache 2.4.68 (Apache Lounge, Jun 2026 build) at C:\Apache24, reinstalled Aug 2026, running since 4 Oct 2026 | ⚠️ |
| App hosting | mod_wsgi with Python 3.13 runs `velodrome-master\wsgi.py`. DocumentRoot is `velodrome-master\server\client\build`. | ❌ (fails on load, see section 10) |
| HTTPS | `httpd-ahssl.conf` on port 443 with a Let's Encrypt certificate from C:\Certbot, renewed by a Task Scheduler job | ❓ renewal not checked |
| Port 80 | Only Apache's sample "dummy-host" sites. No redirect to https. | ⚠️ |
| Database server | SQL Server 2019 on the same VM | ✅ |
| Databases | `VelodromeDatabase` is stuck in "Restoring…". `NewVelodromeDatabase` is readable. | ❌ / ✅ |
| Startup | Task Scheduler job "StartServerOnBoot" | ❓ not reviewed |
| Config notes | HowToStart.txt describes FastAPI on :8000, which is out of date and not what runs | ⚠️ |
| Python config | `WSGIPythonHome` points at a file (python.exe) instead of a folder | ⚠️ |

---

## 3. Code components

| Component | Location | Tech | What it does | Status |
|---|---|---|---|---|
| Production backend | `velodrome-master/server` | Flask 3.1, Python 3.13, SQLAlchemy 2, pyodbc, pandas | REST API, login, data collectors | ❌ live (fails to load), code exists |
| Production frontend | `velodrome-client/src` (source) and `server/client/build` (deployed) | React 17, TypeScript, Redux, MUI plus react-bootstrap, Highcharts 10, Google Maps | Dashboard, graph builder, maps | ⚠️ source may differ slightly from the deployed build |
| Data collectors | `server/data_collector` (tp_collector.py, spreadsheet_collector.py), `update.py`, `jobs.py` | Python | Pull TrainingPeaks and Google Sheet data into the DB | ⚠️ manual only |
| FastAPI rewrite | `velodrome-master/fastapi_service` | Python 3.9, compiled .pyc only, Aug 2024 | Unfinished rewrite of the API | ➖ abandoned, no source, never deployed |
| 2022 backend and frontend | `my_src`, `src` (archives) | Flask, Python 3.7/3.8, React 17 JS | First version | ➖ superseded |
| PCS scraper | `maors_code` (2022) | Python, compiled .pyc only | Scraped ProCyclingStats | ➖ no source, one-off |
| Tests | velodrome-master | pytest | Unit and integration tests | ❌ written for 2022 code |
| CI | GitHub workflow | Python 3.7 target | | ❌ outdated |
| Leftovers | `google-maps/`, `my-app/`, `pages/unused`, many `build_*` backups, `grouped.xlsx`, `new_check.xlsx` | | Scaffolds, old pages, unopened spreadsheets | ➖ |

---

## 4. Data sources and how data gets in

| Source | What is collected | How | Last run | Status |
|---|---|---|---|---|
| **TrainingPeaks coach API** | Bike workouts; mean-max power, HR, cadence and speed (5s to 3h); time in zones; 1-minute GPS and sensor streams; about 45 daily wellness fields (HRV, sleep, weight, fatigue, mood, soreness, stress, SpO2…) | `tp_collector.py`, OAuth token (held in memory only) | 8 Nov 2025 (pulled Aug–Nov 2025) | ⚠️ manual, token lost on restart |
| **Team Google Sheet "BGU Data"** | Daily rider questionnaire, coach responses, race results with DS and rider ratings, lab body composition, injuries, illnesses, crashes, equipment | `spreadsheet_collector.py` with a Google service account | ❓ data ends Aug 2024 to Feb 2025 | ⚠️ manual |
| **ProCyclingStats** | Riders (whole peloton), teams, rider-team seasons, stages, stage results | One-off scrape, source lost | Stage data ends Oct 2021 | ➖ not maintained |
| Strava | Only an ID column | Never integrated | | ➖ |

**Scheduling:** there's no working automation. The scheduler is commented out in the app. A cron at 20:35 only exists when `server.py` is started directly. Updates were run by hand with `update.py` or by editing date ranges in `jobs.py`.

**Rider list:** each season's riders come from the "Israel - Premier Tech" team row in the PCS teams data. Coaches are a hardcoded list.

---

## 5. Database inventory (NewVelodromeDatabase, 36 tables)

`NewVelodromeDatabase` is a snapshot from about Feb 2025. Data pulled after that (Aug–Nov 2025) is probably only in the stuck `VelodromeDatabase`.

### 5.1 Training (TrainingPeaks)

| Table | Rows | Period | Riders | Holds | Status |
|---|---|---|---|---|---|
| workouts | 123,824 | Jan 2005 – 31 Dec 2024 | 55 | One row per bike workout: duration, distance, TSS, IF, elevation, temperature, TP link… | ⚠️ several always-empty columns |
| workouts_powers | about 123,761 | same | | Avg power, NP, mean-max 5s–3h, zones | ⚠️ mean-max for about 41% of workouts (2022 check) |
| workouts_hrs | 124,390 | same | | Avg and max HR, mean-max, zones | ⚠️ more rows than workouts, so orphans or duplicates |
| workouts_cadences | about 123,761 | same | | Cadence mean-max | ⚠️ |
| workouts_speeds | about 123,761 | same | | Avg speed, mean-max | ⚠️ |
| workout_details | 2,388,898 | | 13,283 workouts | 1-minute GPS and sensor stream (lat/long, power L/R, HR, cadence, speed, temp) | ⚠️ about 11% of workouts, averaging bug (section 10) |
| normalized_workouts_powers | 1,334,085 | Jan 2005 – Sep 2024 | 121,917 workouts | 83 columns: raw and normalized power, zones, VI, weights | ➖ no code uses it, about 11 rows per workout |
| metrics | 7,870 | Jan 2021 – 31 Dec 2024 | 40 | Daily wellness (HRV, sleep, weight, fatigue…) | ✅ |
| tp_weights | 0 | | | Weight history | ➖ empty (weight comes from metrics) |
| workout_speeds | 0 | | | Old duplicate of workouts_speeds | ➖ |

### 5.2 Team Google Sheet (gs_*)

| Table | Rows | Period | Riders | Holds | Status |
|---|---|---|---|---|---|
| gs_rider_responses | 32,305 | Dec 2021 – 14 Aug 2024 | 90 names | Daily questionnaire: sleep, fatigue, mood, training satisfaction, stress, travel | ⚠️ linked by name only |
| gs_coach_responses | 4,118 | ❓ | | Coach questionnaire | ❓ |
| gs_race_results | 1,731 | Jan 2022 – 9 Feb 2025 | 125 names | Race results, DS and rider ratings, race power | ⚠️ linked by name only |
| gs_rider_illnesses | 4,898 | ❓ | | Illness records | ❓ |
| gs_rider_injuries | 4,743 | ❓ | | Injury records | ❓ |
| gs_rider_crashes | 341 | ❓ | | Crash records | ❓ |
| gs_rider_equipments | 517 | ❓ | | Equipment | ❓ |
| gs_rider_weights | 383 | ❓ | | Lab body composition (skinfolds, fat %, muscle mass) | ❓ |
| gs_rider_responses_v2 | 0 | | | Unused copy | ➖ |

### 5.3 ProCyclingStats

| Table | Rows | Period | Holds | Status |
|---|---|---|---|---|
| cyclists | 22,636 | | Whole pro peloton: name, DOB, nation, PCS link. About 48 have a TrainingPeaks ID (the team). | ⚠️ weight and height for about 21% |
| teams | 4,372 | | Teams | ✅ |
| cyclists_teams | 96,897 | Seasons 2005–2022 | Rider-team-season links | ✅ |
| stages | 8,935 | Jan 2015 – Oct 2021 | Race stages, 41 columns incl. VeloViewer data and altitude bands | ⚠️ the code doesn't know the extra columns |
| stages_results | 1,896 | | Stage results | ⚠️ small |
| cyclists_stats, cyclists_stages_results, cyclists_nrs_by_seasons, teams_in_stages, teams_stages_results | 0 | | Planned tables | ➖ empty |

### 5.4 App tables

| Table | Rows | Holds | Status |
|---|---|---|---|
| users | 20 | Logins with role | ✅ |
| coaches | 17 | Coach records | ✅ |
| charts | 5 | Saved graph definitions (raw JSON) | ✅ |
| views | 2 | Saved tab layouts (raw JSON) | ✅ |
| pinned_cyclists | 2 | Pinned riders per user | ✅ |
| users2cyclists | 0 | Which users may see which riders (FastAPI only) | ➖ never used |
| workouts_report (view) | | Reporting view | ❓ |

The 2022 warehouse database with weekly fact tables still exists in the code, but the current UI doesn't use it.

---

## 6. Backend API (Flask, under /api)

| Endpoint | Purpose | Auth | Status |
|---|---|---|---|
| `auth/login` | Login, returns JWT (HS256) | none (login) | ✅ |
| `auth/register` | GET lists users, POST creates a user with any role, PUT changes email or role | **none** | ❌ critical security hole |
| `workouts` | Main feed: raw per-workout rows for chosen riders and dates (workout, mean-max power, PCS weight, same-day questionnaire, daily weight) | JWT, user name taken from a query parameter | ⚠️ drops workouts without power, questionnaire join mostly misses |
| `maps` | Last rider locations and the day's routes | JWT | ⚠️ averaging bug |
| `best_metric_filter` | Best values for a metric | JWT | ❓ |
| `charts/persistence` | Save and load a user's graphs | JWT | ✅ |
| `views/persistence` | Save and load a user's tab layouts | JWT | ✅ |
| `pinned_cyclists/persistence` | Save and load pinned riders | JWT | ✅ |
| `charts/polar` | Radar chart data | **none** | ❌ always fails, frontend works around it |
| `charts/training_totals`, `charts/best_powers` | 2022 summary charts | JWT | ➖ legacy |
| `reports/cyclists_names` | Rider name list | JWT | ✅ |
| `team/cyclists`, `team/coaches`, `profiles/*` | Team and profile data | JWT | ⚠️ adding a cyclist crashes |
| `weights` | Rider weights | JWT | ❓ |
| `training_peaks` | TrainingPeaks OAuth callback | **none** | ⚠️ |

**Roles:** admin, coach, cyclist and pending. New users stay "pending" until approved.

**Cross-cutting problems:** database sessions are never closed (a connection leak), weight is fetched with one query per row, logging runs at DEBUG level (server.log is 520 MB), and errors are hidden by bare `except` blocks.

---

## 7. Frontend features (velodrome-client)

| Feature | What it does | Status |
|---|---|---|
| Login | Email and password, then a JWT | ✅ |
| Rider picker | Choose riders by season, with pinned riders | ✅ |
| Time range | Choose a date range | ✅ |
| View tabs | Tabs, each holding saved graphs (stored per user) | ✅ |
| Graph builder | Line and multi-line, time bar, total bar, scatter, polar/radar with power table | ✅ |
| Default graph groups | Training, Performance (power), Metrics (wellness and questionnaire), Rider comparison | ✅ |
| Radar / Record Power Profile | Rider power and W/kg per duration against p10–p90 benchmarks | ⚠️ benchmarks hardcoded in PolarChart.tsx |
| Maps page | Last known rider locations and the day's routes on Google Maps | ⚠️ GPS for only about 11% of workouts |
| Help page | Markdown help | ✅ |
| Admin and coach management pages | User and coach admin | ➖ moved to `pages/unused` |

All aggregation (sums, averages, bests, trends) is computed in the browser from raw rows.

---

## 8. Calculations that exist

| Calculation | Where | Notes |
|---|---|---|
| Mean-max power, HR, cadence and speed (5s to 3h) | Stored from TrainingPeaks | Not computed by Velodrome |
| Relative power (W/kg) | Backend `/workouts` and browser | TrainingPeaks daily weight if present, otherwise PCS weight (mixed sources) |
| TSS, IF, NP | Stored from TrainingPeaks | 13–15% missing |
| Training totals (distance, time, TSS, climb) per period | Browser | |
| Percentile benchmarks for the radar | Hardcoded table | Not derived from data |
| Weekly facts (2022) | `tp_summary.py`, warehouse DB | Legacy, rolling 7-day windows, mislabelled zone columns |

---

## 9. Users and usage

- **Accounts:** 20 users and 17 coaches. Saved items: 5 charts, 2 views, 2 pinned-rider sets.
- **Real API traffic:** about 4,500 calls in 2023, about 2,100 in 2024, and 261 in 2025. The last real login was 8 Nov 2025.
- **Latest app log entry:** 11 Sep 2026, a failed login.
- **Scanner traffic:** over 128,000 denied requests from internet scanners, because the server is public.

---

## 10. What is broken right now

| Problem | Effect | Evidence |
|---|---|---|
| `VelodromeDatabase` stuck in "Restoring…" | Any connection to it fails. If the app points to it, this alone causes the 500. | SSMS shows the state, round 4 |
| SQL login password expires | The app can't connect, and `create_app()` fails on load | about 9,400 log errors |
| `wsgi.py` re-runs `activate_this.py` on every failed load | PATH grows past the Windows limit and every request fails until Apache restarts | more than 230,000 log errors, Nov 2024 – Oct 2025 |
| Open register endpoint | Anyone can become admin | Code review, round 2 |
| `/workouts` inner join on power | Workouts without power are dropped | Code review |
| Questionnaire join by name and exact datetime | Most workouts get no questionnaire data | Code review |
| Rider names differ across sources (55 / 40 / 90 / 125) | Data silently fails to link | summary.csv |
| GPS averaging counts missing values as 0 | Routes pulled toward 0,0, and power and HR biased low | Code review |
| Polar endpoint undefined parameters | Always fails | Code review |
| Secrets in files: Google service-account key, TLS key, DB password in HowToStart.txt, coach phone numbers and emails in code | Credentials and personal data exposed | Files reviewed (values not recorded) |

Which database the app's .env points to, and today's exact Apache error, are **not verified**.

---

## 11. What does not exist (gaps)

Compared with Roii's goals for the new system, none of the following exist today:

- **AI or machine learning:** nothing at all. There are no predictions, recommendations or natural-language features.
- **Riding technique analysis:** only mean-max and averages. There's no use of the 1-minute streams for pedalling, L/R balance trends or segment analysis.
- **Tactics or race analysis:** race results and stages are stored, but there are no pages or calculations for them. Only 38 workouts are linked to a race stage.
- **Automated data collection:** everything is run by hand, and there's no monitoring or alerts.
- **One rider identity across sources:** riders are matched by name, and there's no ID mapping.
- **Wellness or readiness views per rider:** the data is stored, but it's only reachable through generic charts.
- **Injury, illness and crash views:** about 10,000 records are stored, but nothing shows them.
- **Rider-facing access:** the cyclist role exists, but there are no rider-specific pages, and per-user rider permissions were never used.
- **Data-quality handling:** duplicates, missing values and stuck databases aren't detected.
- **Backups:** no evidence of a working backup routine. Whether a .bak file exists is ❓.

---

## 12. Not verified (open questions)

1. Which database the live app is configured to use.
2. Today's Apache error log (it was locked and not copied).
3. Whether a backup of the 2025 data exists (.bak on the VM).
4. Who created `NewVelodromeDatabase`, and when.
5. Date ranges for gs_coach_responses, illnesses, injuries, crashes, equipment and weights.
6. The contents of the FastAPI rewrite (compiled only) and of `grouped.xlsx` and `new_check.xlsx`.
