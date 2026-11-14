# Velodrome old system review, round 1

Based only on the files Roii copied from the VM into "Claude - review" (19 Oct 2026). Nothing on the VM was changed. Secrets and personal details are left out.

## Main finding: this is an old version of the code

The imported code is from **2022**. It is not the system described in the 2025 paper, and not what ran from 2023 to 2025.

- The Apache logs show production ran from `C:\Velodrome Project\velodrome-master\` (wsgi.py, a venv, `server\client\build`) under Apache mod_wsgi with Python 3.13.
- In 2023 to 2025 the site called endpoints that don't exist in this code: `/api/workouts`, `/api/maps`, `/api/views/persistence`, `/api/charts/persistence` (the saved custom charts from the paper), `/api/pinned_cyclists/persistence`, `/api/best_metric_filter`, `/api/v2/cyclists/names`, `/api/v2/auth/login`.
- None of the paper's features are in it: no radar chart, no percentile benchmarks, no questionnaire or wellness metrics, no year selector.
- HowToStart.txt describes a third setup (FastAPI/uvicorn on :8000 behind Apache). Today's server reports Apache 2.4.68, while the logs come from Apache 2.4.46. So what runs today is newer than both the code and the logs we have.

## What was imported

| Item | What it is |
|---|---|
| my_src.7z | Flask backend, about Mar–Apr 2022, with a built React app in client/build |
| src.7z | React source for the same 2022 frontend |
| db_scripts.7z | SSMS table scripts (schema plus INSERT data), 12 Jun 2022, about 1 GB unpacked |
| SQL/ | Four scripts from May 2022 (DB definition, workout_powers, workout_speeds, workouts_report view) |
| logs.7z | Apache logs from C:\Apache24, Mar 2021 to 13 Nov 2025 |
| HowToStart.txt | Setup notes |

## What the 2022 code does

**Backend (Python 3.7/3.8):** Flask with flask-restful, SQLAlchemy, Flask-Migrate/Alembic, APScheduler, pandas, and pyodbc for MSSQL. It uses two databases: the main one and a "warehouse" for fact tables. Locally it falls back to SQLite.

- **Data in:** TrainingPeaks only, through the coach API (athletes, workouts, mean-maxes, time in zones, metrics). It logs in either through an OAuth callback or through a Selenium script with a stored login. Only bike workouts are kept.
- **Storage:** each workout is split into workout plus heart rate, power, cadence and speed tables. These hold mean-max values from 5s to 3h, plus time in zones.
- **Summary job** (tp_summary.py): recomputes the last 12 weeks into fact tables:
  - workout metrics: distance, TSS, climb, temperature, rides over 28°C
  - best relative power at 5s, 1m, 5m and 20m (watts divided by the TrainingPeaks weight)
  - weekly metrics
- **API:** JWT login with admin, coach and cyclist roles. Endpoints for training totals, best powers, cyclist names, team cyclists and coaches, profiles, and admin users.
- Leftover ProCyclingStats scraper code exists only as compiled .pyc files, with no source.

**Frontend:** React 17 era, with Redux, react-router, react-bootstrap and Highcharts. Pages:
- Login
- Home
- Cyclists report (multi-cyclist charts: training totals, best powers, weekly trends, temperature range)
- Teams, Manage cyclists, Cyclist profile
- Manage coaches
- Admin users

## Bugs and weak spots in the 2022 code

1. Password login inside protected endpoints calls a method that doesn't exist, so only token login works.
2. The power-trend chart endpoints are stubs with a misspelled class, so they always fail.
3. "Weekly" tables use rolling 7-day windows counted back from now, not calendar weeks. They're wiped and rebuilt every run and only cover 12 weeks.
4. Relative power uses one fixed weight per rider. The weight history is empty, and a missing weight causes NaN values or a crash.
5. The weekly summary reads a zone's lower power bound as if it were minutes in that zone, so the columns look mislabelled.
6. The TrainingPeaks token lives only in memory and is lost on restart. The OAuth callback endpoint has no authentication.
7. The scheduler jobs are commented out, so data was pulled in by hand.
8. Bare `except:` blocks hide errors everywhere, DEBUG is on, and .env is loaded from relative paths.
9. The code's data models don't match the 2022 database (table and column names differ, and the database has about 30 more columns), so this code can't run against that database as-is.

## The data (June 2022 dump)

**Workouts: 92,634 bike workouts from 37 cyclists**, dated 25 Jan 2005 to 10 May 2022. Most fall between 2014 and 2021, with the peak in 2021. All rows link back to TrainingPeaks.

- TSS method: power 77%, undefined 13%, heart rate 7%, none 3%, TRIMP 0.4%. 96% are marked completed.
- Missing values: TSS 13%, IF 15%, elevation about 12%, temperature about 14%, distance 5%, time 3%.
- Always empty: Strava ID, city, location, cyclist mass, intensity, training load, relative effort, altitude bands, hidden, locked.
- Planned fields are mostly empty (planned TSS is 92% empty).
- Only 38 workouts (under 1%) are linked to a race stage.

**Detail tables:**

| Table | Coverage |
|---|---|
| Power | Average and NP for about 80% of workouts. Mean-max curves for about 41% (3h for only 18%). Zones for about 41%. |
| Heart rate | Average and max for about 69%. Mean-max for about 36%. |
| Cadence | Mean-max for about 42%. |
| Speed | Average for 91%. Mean-max for about 46%. |

**Cyclists: 22,628 rows.** This is basically the whole pro peloton, scraped from ProCyclingStats (name, date of birth, nation, PCS link).
- Only 48 have a TrainingPeaks ID; these are the team's own riders.
- About 9% have a Strava ID. Weight and height are filled for about 21%.

**Cyclists' teams: 96,852 rider-season rows** across 4,066 teams, seasons 2005 to 2022.

**Tables that exist but are empty:** weights history, cyclist stats, stage results, rankings by season.

**Missing from the dump entirely:**
- teams, races and stages, users and coaches
- anything for questionnaires or wellness, percentile benchmarks, or saved views and charts

So the paper's subjective metrics and radar-chart benchmarks can't be checked yet.

**Database:** SQL Server 2019. In May 2022 the data file was about 0.6 GB and the log about 3.6 GB. The log keeps growing because the database uses FULL recovery.

## Why the site returns 500 (from logs up to 13 Nov 2025)

1. **Main cause, about 95% of app errors.** wsgi.py runs the venv's activation script on every request. Each run adds to PATH, until PATH passes the Windows limit and every request fails. Restarting Apache only helps for a while. This happened in monthly bursts from Nov 2024 to Oct 2025, more than 230,000 times.
2. **Second cause, about 9,400 errors.** The database login's password expired, because the SQL login has password expiry turned on.
3. Minor errors: a pandas date error, pyodbc precision errors, and a pywin32 DLL error.

Caveat: today's server runs a newer Apache, and we don't have its logs, so today's 500 isn't confirmed yet.

## Usage and security

**Real app traffic:**
- about 4,500 API calls in 2023
- about 2,100 in 2024
- 261 in 2025

The last real login was 8 Nov 2025. Most traffic is internet scanners (more than 128,000 denied requests), because the server is public.

**Sensitive items found in the files (values not recorded):**
- a TLS private key in the code folder
- a database password in HowToStart.txt
- coaches' personal emails and phone numbers hardcoded in the TrainingPeaks collector
- TrainingPeaks login details in .env

These should be rotated or removed, and kept out of the new system.

## Still needed (round 2)

1. **The whole `C:\Velodrome Project\velodrome-master\` folder.** This is the latest code and matters most. Leave out .env and the venv.
2. Any separate FastAPI folder, plus fast_api_logs.txt.
3. **The Apache install that runs today (2.4.68):**
   - conf\httpd.conf, conf\extra\httpd-vhosts.conf, httpd-ssl.conf
   - the last few MB of logs\error.log
4. **The current database:** run db-queries.sql in SSMS and save the results as table-rowcounts.csv and columns.csv.
5. Optional: the Task Scheduler scripts (StartServerOnBoot and the certbot task).

---

# Round 2: velodrome-master and velodrome-client (the production system)

This is the system that ran from 2023 to 2025 and is described in the paper. `velodrome-master/wsgi.py` is exactly what Apache ran. It loads venv313, then `server.create_app()`. `velodrome-client` is the matching TypeScript frontend. Its build file name differs slightly from the deployed one, so the source may be a bit newer or older than what was live.

Skipped while unpacking: .env, venv, node_modules, .git, old build backups, .key/.pem files. A Google service-account key file was found and deleted unopened. It's still inside the zip and on the VM.

## Backend (Flask 3.1, Python 3.13, SQLAlchemy 2, pyodbc to MSSQL, pandas)

- Bearer JWT login with roles admin, coach, cyclist and pending. New users stay "pending" until approved.
- The main endpoint is `/api/workouts`. It returns raw per-workout rows for the chosen riders and dates: workout fields, mean-max power, PCS weight, same-day questionnaire answers and daily weight. **The browser does all the aggregating and charting.**
- Other endpoints:
  - `/maps` and `/best_metric_filter`
  - legacy `charts/training_totals` and `charts/best_powers`
  - `charts/polar`
  - persistence for saved charts, views and pinned riders per user, stored as raw JSON
  - `weights` and the TrainingPeaks OAuth callback
  - team, cyclists, coaches, profiles, and auth login and register
- The weekly fact tables and the summary job are legacy and no longer drive the UI.

## The three data sources

1. **TrainingPeaks API:**
   - workouts with HR, power, cadence and speed mean-maxes and zones
   - new: 1-minute GPS and sensor streams (`workout_details`: lat/long, power L/R, HR, cadence, speed, temperature), which feed the Maps page
   - new: daily wellness metrics, about 45 fields: HRV, sleep hours, quality and stages, weight, fatigue, mood, soreness, stress, SpO2, pulse and more
2. **The team's Google Sheet "BGU Data"**, read through a service account into gs_* tables:
   - daily rider questionnaire (sleep, fatigue, mood, training satisfaction, stress, travel). These are the paper's subjective metrics.
   - race results with DS and rider ratings and race power numbers
   - lab anthropometry (skinfolds, body fat, muscle mass)
   - injuries, illnesses, crashes, equipment, coach responses
3. **ProCyclingStats** data in the cyclists, teams, cyclists_teams, stages and stages_results tables. This was a one-off import, and the scraper source isn't here.

**How updates ran:** by hand, with `update.py` or by editing date ranges in `jobs.py`. The scheduler is commented out in the app. A 20:35 cron only runs when the server is started directly. Rider lists come from the "Israel - Premier Tech" team row for each year.

## Frontend (React 17, TypeScript, Redux, MUI plus react-bootstrap, Highcharts 10, Google Maps)

**Home page:**
- pick riders by year, with pinned riders
- pick a time range
- view tabs, each holding saved graphs

**Graph builder:**
- types: line and multi-line, time bar, total bar, scatter, and polar/radar with a power table
- default groups: Training, Performance (power), Metrics (wellness and questionnaire), Rider comparison

**Other pages:** Maps (last known rider locations and the day's routes) and Help (markdown). The old admin and coach pages are unused.

The radar chart's percentile benchmarks (p10 to p90 of power and W/kg per duration, "Record Power Profile") are **hardcoded** in PolarChart.tsx, not stored in the database.

## FastAPI rewrite: source missing

`velodrome-master/fastapi_service/` holds only compiled .pyc files (Python 3.9, Aug 2024). Its feature folders mirror the Flask API, plus a new `user2cyclists` piece that controls which users may see which riders. HowToStart.txt says production now runs this FastAPI service, so the code running today may exist only somewhere else.

## Security (most urgent first)

1. **Critical:** `/api/auth/register` has no authentication.
   - GET lists every user.
   - POST creates a user with any role, including admin.
   - PUT changes any user's email or role.

   Anyone on the internet could make themselves admin.
2. `/api/charts/polar` and the TrainingPeaks callback have no auth. `/workouts` takes the user name as a plain query parameter and uses it only for logging.
3. Secrets that should be rotated or removed:
   - a Google service-account key and the TLS key in the code folder
   - the database password in HowToStart.txt
   - coaches' phone numbers and emails hardcoded in the collector
4. Logging runs at DEBUG level. `server.log` is 520 MB, and the user log records the emails of failed logins.

## Bugs and design issues

1. **The 500 errors:**
   - `wsgi.py` re-runs `activate_this.py` on every request, so PATH keeps growing until Windows refuses it (more than 230,000 failures in the logs).
   - The SQL login's password also expires.
2. **Data lost in `/workouts`:**
   - It does an inner join on power, so workouts with no power row disappear.
   - It joins questionnaire answers by rider name and exact datetime. Workouts have a time of day and answers only a date, so most workouts likely get no questionnaire data.
3. **GPS streams:** missing values count as 0 when averaging. Routes get dragged toward 0,0, and power and HR are biased low when a sensor drops out.
4. **Performance:** every request opens a database session that's never closed (a connection leak), and weight is looked up with one query per workout row.
5. Relative power uses the TrainingPeaks daily weight when available, otherwise the PCS weight, so it mixes sources.
6. The polar chart endpoint always fails (undefined parameters). The frontend works around it.
7. Adding a cyclist crashes because of a missing argument, and coaches are still a hardcoded list.
8. Hardcoded `C:\Velodrome Project\...` log paths, bare `except` blocks, and CI that still targets Python 3.7.
9. The tests are for the 2022 code and won't run against this version.

## Activity

The data collector last ran on 8 Nov 2025 (workouts for Aug to Nov 2025). The latest app log entry is 11 Sep 2026, a failed login, so the app was still answering requests then.

## Still missing

1. **The FastAPI source:** a folder containing `fastapi_service\main.py`, or a VSCode recent workspace.
2. **The Apache config that serves the site now:** search the running Apache's conf for "velodrome", "wsgi" or "ProxyPass".
3. **Current database row counts and columns** (`db-queries.sql`), especially the metrics, workout_details, gs_*, users, views, charts and teams tables.
4. Optional: the PCS scraper, and `grouped.xlsx` and `new_check.xlsx` in velodrome-master (not opened yet).

---

# Round 3: the current Apache install and fastapi_service

## FastAPI was never used in production

- `fastapi_service.7z` again holds only compiled .pyc files (Python 3.9, 23–24 Aug 2024), with no source.
- The current Apache config has **no ProxyPass to :8000**. mod_proxy is loaded but never configured, and every request goes to Flask through mod_wsgi.
- So HowToStart.txt is out of date. The Aug 2024 FastAPI rewrite looks abandoned, and **the Flask app in velodrome-master is the real production backend**.
- Only the rewrite's structure is known: auth, charts, cyclists, maps, metrics, pinned_cyclists, rider_responses, teams, user2cyclists, users, views, workouts, workouts_powers.

## Current Apache (2.4.68, reinstalled at C:\Apache24 in Aug 2026)

- `httpd.conf` was last edited on 9 Aug 2026, and Apache has been running since 4 Oct 2026.
- mod_wsgi uses Python 3.13. DocumentRoot points at `velodrome-master\server\client\build`.
- `httpd-ahssl.conf` serves the :443 site. It sends everything to `velodrome-master\wsgi.py` and uses a Let's Encrypt certificate from C:\Certbot.
- `httpd-vhosts.conf` still has Apache's sample "dummy-host" sites switched on. Port 80 serves no site and doesn't redirect to https.
- `WSGIPythonHome` points at `python.exe` (a file), but the setting expects a folder.

## Why the site returns 500 (now backed by the config)

The two causes feed each other:
1. `create_app()` connects to MSSQL as soon as it loads. If the SQL login fails (expired password), `wsgi.py` fails to load.
2. mod_wsgi doesn't cache a script that failed to load, so it re-runs `wsgi.py` on every request. Each run adds the venv to PATH again.
3. After enough requests PATH passes 32,767 characters, and every request fails until Apache restarts, even after the database is fixed.

This matches the old logs: login failures first, then a flood of PATH errors. Today's logs (`logs\error.log`, `ssl_request.log`) weren't in the archive, probably because Apache had them locked, so today's 500 still isn't confirmed.

## Still missing

1. The end of `C:\Apache24\logs\error.log`, and `ssl_request.log`. Copy them to the desktop first, then zip the copies.
2. Current database row counts and columns, from `db-queries.sql`.
3. The FastAPI .py source, only if it exists somewhere. This is low priority.

---

# Round 4: current database (NewVelodromeDatabase, row counts and columns)

## VelodromeDatabase is stuck in "Restoring…"

The original database can't be opened, so any app connecting to it fails. That alone would cause the 500 errors. It most likely comes from a restore started with NO RECOVERY that was never finished, probably when NewVelodromeDatabase was created.

We don't know yet which database the app's .env points to. Leave it as it is until implementation.

## What NewVelodromeDatabase holds (36 tables)

### Training (TrainingPeaks)

| Table | Rows | Note |
|---|---|---|
| workouts | 123,824 | Up from 92,634 in 2022 |
| workouts_powers, workouts_cadences, workouts_speeds | about 123,761 each | |
| workouts_hrs | 124,390 | More than workouts, so there are orphan or duplicate rows |
| workout_details (1-minute GPS and sensor streams) | 2,388,898 | |
| normalized_workouts_powers | 1,334,085 | 83 columns. No code we've seen uses it. About 11 times the number of workouts, so likely duplicates or a different grain. |
| metrics (daily wellness) | 7,870 | |
| tp_weights | 0 | |

### Team Google Sheet

| Table | Rows |
|---|---|
| gs_rider_responses (daily questionnaire) | 32,305 |
| gs_rider_illnesses | 4,898 |
| gs_rider_injuries | 4,743 |
| gs_coach_responses | 4,118 |
| gs_race_results | 1,731 |
| gs_rider_equipments | 517 |
| gs_rider_weights | 383 |
| gs_rider_crashes | 341 |
| gs_rider_responses_v2 | 0 (unused copy) |

### ProCyclingStats

| Table | Rows | Note |
|---|---|---|
| cyclists | 22,636 | |
| cyclists_teams | 96,897 | |
| teams | 4,372 | |
| stages | 8,935 | 41 columns, including VeloViewer data and altitude bands, more than the code knows about |
| stages_results | 1,896 | |

Still empty: cyclists_stats, cyclists_stages_results, cyclists_nrs_by_seasons, teams_in_stages, teams_stages_results.

### App

| Table | Rows |
|---|---|
| users | 20 |
| coaches | 17 |
| charts (saved graphs) | 5 |
| views | 2 |
| pinned_cyclists | 2 |
| users2cyclists | 0 (feature never used) |
| workout_speeds | 0 (old duplicate) |

There's one view, workouts_report.

## What it means

- **The data is the valuable part.** About 124k workouts with full breakdowns, 2.4M GPS minutes, 32k questionnaire days, wellness, injuries, illnesses, race results with ratings, and the whole PCS peloton and calendar.
- **Real app usage was a handful of people:** 20 users and 5 saved charts.
- **The schema has drifted.** There are tables the code doesn't know about, empty leftovers and v2 copies, duplicate HR rows, and a main database stuck mid-restore.

Still open (optional): the date range and rider count for each table.

## Date ranges and riders (summary.csv, NewVelodromeDatabase)

| Data | From | To | Riders |
|---|---|---|---|
| Workouts (TrainingPeaks) | Jan 2005 | 31 Dec 2024 | 55 |
| Wellness metrics | Jan 2021 | 31 Dec 2024 | 40 |
| Daily questionnaire (Sheet) | Dec 2021 | 14 Aug 2024 | 90 names |
| Race results and ratings (Sheet) | Jan 2022 | 9 Feb 2025 | 125 names |
| PCS race stages | Jan 2015 | Oct 2021 | – |
| GPS/sensor streams | – | – | 13,283 workouts (about 11%) |
| normalized_workouts_powers | Jan 2005 | Sep 2024 | 121,917 workouts |

What it tells us:

1. **NewVelodromeDatabase is a snapshot from about early 2025.**
   - The newest row in any table is 9 Feb 2025.
   - The logs show workouts being pulled for Aug to Nov 2025.
   - So the 2025 data is probably only in the VelodromeDatabase stuck in "Restoring…". It's worth checking the VM for a .bak backup.
2. **Each source covers a different window.** The full combined picture only exists for about Dec 2021 to Aug 2024.
3. **Rider names don't match across sources** (55, 40, 90 and 125 distinct riders). The app joins questionnaires by name, so data silently drops. The new system needs a proper rider ID mapping.
4. **GPS streams cover only about 11% of workouts.**
5. **normalized_workouts_powers looks like a one-off table with duplicates**: about 11 rows per workout, and it stops in Sep 2024.
