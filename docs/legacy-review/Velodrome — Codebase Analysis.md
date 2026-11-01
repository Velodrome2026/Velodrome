# Velodrome — Codebase Analysis

Oct 24, 2026 · @Hillel

## Summary

Velodrome is a training-analytics dashboard for the Israel – Premier Tech team's coaches, and its data has been frozen since 31 Dec 2024. A coach logs in, picks a team and season, selects riders and a time range, and reads configurable charts of training load, power, climbing, temperature and riders' self-reported sleep, fatigue and mood. A maps page shows each rider's last location and ride routes.

The live site at velodrome.cs.bgu.ac.il shows empty charts and "No riders were found" because no workouts newer than 2024-12-31 exist, and every time filter looks back from today. This analysis covers the backend repo (`cdalab/velodrome-backend`, branch `deployment`), the frontend repo (`cdalab/velodrome-client`, branch `master`) and the live SQL Server database on the VM at 132.73.84.222. Nothing was changed during the inspection.

## Architecture

**Three data sources feed one SQL Server that the API and app read**
*Velodrome as deployed on the VM, October 2026*

```mermaid
flowchart TD
    TP["<b>TrainingPeaks API</b><br/>Workouts, best efforts, zones,<br/>per-second detail, body metrics"]
    GS["<b>Team Google Sheet</b><br/>8 tabs: questionnaires, races,<br/>health, equipment, body tests"]
    PCS["<b>ProCyclingStats</b><br/>Riders, teams, race stages<br/>(scraped earlier; no code here)"]
    IMP["<b>Nightly import (Python)</b><br/>tp_collector.py and spreadsheet_collector.py, APScheduler at 20:35<br/>⚠️ Broken: called without its date; no data after 2024-12-31"]
    DB["<b>SQL Server Express on the VM</b><br/>NewVelodromeDatabase: 124K workouts, 2.4M detail rows, 22K riders, 32K questionnaire answers<br/>VelodromeDataWarehouse: small weekly summary tables, nearly unused"]
    API["<b>Flask API: /api on port 4444</b><br/>About 19 endpoints, JWT roles; /workouts aggregates per rider per day with pandas<br/>Also serves the built React app from server/client/build"]
    APP["<b>React app at velodrome.cs.bgu.ac.il</b><br/>React 17, TypeScript, Redux, Highcharts, Mapbox; separate repo velodrome-client<br/>Views of about 21 charts, custom chart builder, rider filters, maps page"]
    USERS["<b>Coaches and staff</b>"]

    TP --> IMP
    GS --> IMP
    IMP --> DB
    PCS --> DB
    DB --> API
    API -- JSON over HTTPS --> APP
    APP --> USERS

    style IMP fill:#fbeeee,stroke:#d33
```

*Velodrome architecture · 3 sources, 4 layers*

Everything converges on one SQL Server database; the only part that has stopped is the nightly import, which is why the live charts are empty.

## Database

All data lives in SQL Server Express on the VM (`ISE-NODEJS-W15\SQLEXPRESS`), almost entirely in **NewVelodromeDatabase**. Workouts run from 2005 to 2024-12-31. The second database, **VelodromeDataWarehouse**, holds only small weekly summary tables (21–325 rows each) and is nearly unused.

| Table | Rows | What it holds | Source |
|---|---|---|---|
| workout_details | 2,388,898 | Second-by-second ride samples: power, HR, cadence, speed, GPS | TrainingPeaks |
| normalized_workouts_powers | 1,334,085 | Normalized power data; no code for it in this version | Other branch |
| workouts | 123,824 | One row per ride: time, distance, TSS, IF, elevation, temperature | TrainingPeaks |
| workouts_powers / _hrs / _cadences / _speeds | ~124,000 each | Best efforts (5 s to 3 h) and time in zones per ride | TrainingPeaks |
| cyclists_teams | 96,897 | Rider ↔ team membership per season | ProCyclingStats |
| gs_rider_responses | 32,305 | Daily questionnaire: sleep, fatigue, mood, stress, travel | Google Sheet |
| cyclists | 22,636 | Riders, mostly scraped pro peloton | ProCyclingStats |
| stages | 8,935 | Race stages | ProCyclingStats |
| metrics | 7,870 | Daily body metrics: weight, HRV, sleep | TrainingPeaks |
| gs_rider_illnesses / _injuries | 4,898 / 4,743 | Health incidents | Google Sheet |
| teams | 4,372 | Teams per season, back to the 1950s | ProCyclingStats |
| gs_coach_responses | 4,118 | Weekly coach rating of each rider | Google Sheet |
| gs_race_results | 1,731 | Race results with rider and DS ratings | Google Sheet |
| gs_rider_equipments / _crashes / _weights | 517 / 341 / 383 | Equipment issues, crashes, body composition | Google Sheet |
| users | 21 | 3 admin, 13 coach, 5 guest | App |
| charts / views / pinned_cyclists | 5 / 2 / 2 | Saved user layouts, stored as raw JSON text | App |

Tables such as `users2cyclists`, `teams_in_stages` and `gs_rider_responses_v2` exist but are empty; they come from race-prediction and classifier branches.

## Backend API and frontend

The backend is Flask + SQLAlchemy + pandas on port 4444, with about 19 endpoints under `/api` behind a bearer token and admin / coach / cyclist roles. Two endpoints do most of the work.

| Endpoint | Roles | What it does |
|---|---|---|
| `GET /api/workouts` | all | Joins workouts, best powers, rider weight and questionnaire answers; groups per rider per day with sum, mean, max, min, count; adds power per kg and variability index (NP ÷ average power) |
| `GET /api/best_metric_filter` | all | Keeps riders whose best power in a period exceeds a percentile threshold (the "Filter by Metric" box) |
| `GET /api/reports/cyclists_names` | all | Rider list for a team and year |
| `GET /api/maps` | all | Last location and ride routes per rider for a date |
| `POST /api/auth/login`, `/api/auth/register` | public | Login returns a JWT valid 4 weeks; new users start as `pending` |
| `/api/charts/persistence`, `/api/views/persistence`, `/api/pinned_cyclists/persistence` | user | Save and load each user's charts, views and pinned riders |
| `/api/team/*`, `/api/profiles/*`, `/api/admin/users` | admin, coach | Rider, coach and user management; the admin route is commented out |

The frontend lives in the separate `velodrome-client` repo: React 17, TypeScript, Redux, Highcharts, MUI and Mapbox.

- **Main screen:** rider selection on the left (team, year, rider class, metric filter, pinning), chart tabs called views in the middle, a time-range picker.
- **Charts:** about 21 built-in charts in 7 types: bar over time, bar totals, scatter, three line variants and a polar power chart with a power table.
- **Custom charts:** users create and edit charts in a form with a live preview; layouts save to the server.
- **Metrics:** about 60 options: power from 5 s to 3 h in watts and W/kg, TSS, IF, distance, elevation, temperature, energy, weight, sleep, fatigue, mood, stress.
- **Percentiles:** the reference power profile (p10–p90 per duration) is a hardcoded table in `PolarChart.tsx`, used by both the polar chart and the metric filter.

## Problems to fix in a rebuild

The most urgent fault is the broken nightly import; the rest are reasons to rebuild rather than patch.

| Area | Problem | Effect |
|---|---|---|
| Data import | The scheduled job in `server.py` calls `add_workouts()` without its required date argument; the TrainingPeaks refresh token is likely expired too | Import fails every night; no data after 2024-12-31 |
| Secrets | Google service-account key committed in `server/data_collector/`; Mapbox token hardcoded in the frontend; a plain-text email password and an API key in comments in `user.py` | Must be rotated regardless of the rebuild |
| Portability | About 40 hardcoded writes to `C:\Velodrome Project\...`; imports `pywin32` | Runs only on this Windows VM |
| Passwords | `set_password` uses `method="sha256"`, which current Werkzeug rejects | New users can't be created; hashes were made by hand in a terminal |
| Performance | `/api/workouts` loops row by row in pandas, queries the DB per row, and writes `new_check.xlsx` on every request | Slow responses as ranges grow |
| Repo hygiene | About 25 old build folders, a stray Express/Node setup, dozens of dead branches, CI on Python 3.7 while the server runs 3.13 | Hard to tell what is live |
| Features | Rider classes (sprinter, climber, ...) are filterable in the UI but no data fills them; registration doesn't call the server | Dead UI paths |

## Open questions

- [ ] Does the team still use TrainingPeaks as its training-data source?
- [ ] Is the same Google Sheet (8 tabs) still filled in daily?
- [ ] Which of the ~21 built-in charts do coaches actually use?
- [ ] Should the rebuild keep SQL Server on the VM, or move to a hosted database?
- [ ] Rotate the committed Google key, Mapbox token and email password.
