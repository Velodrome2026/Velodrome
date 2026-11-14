# Velodrome 2.0: system framework

Draft v0.1, 19 Oct 2026, Roii Agassi.

Velodrome 2.0 is a from-scratch rebuild of the Israel Premier Tech analytics platform. It turns the
team's training, wellness, health and race data into decisions on training, race selection and
tactics, with an AI layer on top.

This draft covers planning only. It's based on the 2025 paper and on the review of the old system
([old-system-review.md](../legacy-review/old-system-review.md) and
[old-system-map.md](../legacy-review/old-system-map.md)). Where a choice is still open, the draft states a
default and lists it under [Open decisions](#open-decisions).

## Vision

Velodrome 2.0 moves from a chart viewer to a decision support system for the whole team. The 2025
paper names this as its own long-term goal: help directeurs sportifs allocate riders to races and help
coaches optimise training plans.

What carries over from the paper:

- **Team-level, multi-rider comparison.** Most tools (TrainingPeaks WKO5, Golden Cheetah) analyse one
  athlete. Velodrome compares many.
- **Objective and subjective data together.** Objective means power, relative power, distance,
  elevation and TSS. Subjective means sleep, fatigue, mood, stress and training satisfaction from daily
  questionnaires.
- **Two core comparisons.** Several riders side by side, with a radar chart against percentile
  benchmarks; and one rider across periods, such as Tour de France month versus recovery month.
- **Custom charts and saved views per user.**

What Roii adds for 2.0:

- One place that manages all rider data, collected automatically.
- Per-rider views that help improve riding technique, not only fitness.
- Statistics and tactics analysis for races.
- An advanced AI component.
- A new user interface.

## Users and the decisions they make

Five user types are assumed until confirmed. Each gets views built around their decisions, not one
generic dashboard.

| User | Main decisions | What they need from Velodrome |
| --- | --- | --- |
| Directeur sportif | Who rides which race, and in what role | Readiness, race-specific power profile, past results on similar courses, selection suggestions |
| Coach | How to adjust each rider's training | Training load trends, wellness, power curve progress, technique metrics, alerts |
| Performance analyst | What the data says across the team | Full data access, custom charts, comparisons, exports |
| Rider | How am I doing, and what to work on | Own data only, daily questionnaire, personal trends and feedback |
| Admin | Who can see what | Users, roles, per-rider permissions, data source status |

## Design principles

Each principle answers a concrete failure found in the old system.

| Principle | Why (what went wrong before) |
| --- | --- |
| One rider identity across all sources | Riders were matched by name, so 55, 40, 90 and 125 "riders" across sources failed to link and data silently dropped |
| Automatic, monitored data collection | Every update was run by hand, the scheduler was commented out, and nobody noticed when data stopped |
| Analytics computed on the server, once | The browser recalculated everything from raw rows, so each chart was slow and logic was duplicated |
| Keep raw data, clean it in a separate step | Bugs like counting missing GPS values as 0 corrupted stored data with no way back |
| Data quality is visible | Duplicates, gaps and a database stuck in "Restoring" went unnoticed |
| Secure by default | An open register endpoint let anyone become admin, and secrets sat in code and notes |
| Benchmarks come from data, not code | Radar percentiles were hardcoded in the frontend |
| AI is explainable and advisory | Coaches and DSs decide. The AI shows its reasons and its confidence |
| Reproducible deployment and backups | A single hand-configured VM, no working backups, and 2025 data that may now be lost |

## Architecture overview

Data moves down five layers, from sources to the people who use it. The key change from the old system
is that every record passes the identity service, and is checked and stored raw, before anything is
calculated.

```
Data in       source connectors → ingestion scheduler → identity service
Storage       data store (raw zone, clean core tables, streams) + data quality monitor
Analytics     metrics engine
Intelligence  AI services, AI assistant
Application   API and access control → web app, rider app
(Platform and operations underneath all layers)
```

The metrics engine and AI read only clean core tables. The web app and rider app reach data only
through the API, which enforces who can see which riders.

## Component map

12 components in five layers. Each is scoped to a single job, so it can be designed, built and tested
on its own.

| # | Component | Layer | What it does | Replaces in the old system |
| --- | --- | --- | --- | --- |
| 1 | Source connectors | Data in | TrainingPeaks API (workouts, streams, wellness), rider questionnaire, health and race records, ProCyclingStats, optional FIT files and weather | tp_collector.py, spreadsheet_collector.py, the lost PCS scraper |
| 2 | Ingestion scheduler | Data in | Runs each connector on a schedule, retries failures, records every run | Manual update.py and jobs.py |
| 3 | Identity service | Data in | Maps every source's rider IDs and name spellings to one rider ID, with a review queue for unclear matches | Name matching (full_name = rider_name) |
| 4 | Data store | Storage | Raw zone (as received), clean core tables, time-series store for 1-second and 1-minute streams | One SQL Server DB with drifted tables |
| 5 | Data quality monitor | Storage | Checks freshness, gaps, duplicates and outliers per source, and alerts admins | Nothing |
| 6 | Metrics engine | Analytics | Computes training load, power curves, records, benchmarks, technique and race metrics once and stores them | Browser-side aggregation, warehouse tables |
| 7 | AI services | Intelligence | Readiness and risk prediction, race selection support, performance forecasts, anomaly detection | Nothing |
| 8 | AI assistant | Intelligence | Answers questions in plain language over the team's data, and writes rider and race briefs | Nothing |
| 9 | API and access control | Application | One API for the UI, with login, roles, per-rider permissions and an audit log | Flask API with open endpoints |
| 10 | Web app | Application | Role-based dashboards, rider profiles, comparisons, races, health, chart builder | velodrome-client React app |
| 11 | Rider app (mobile-friendly) | Application | Daily questionnaire, own data and feedback for riders | Google Sheet forms |
| 12 | Platform and operations | Platform | Hosting, CI/CD, backups, secrets, monitoring | Hand-configured Windows VM |

## Core data model

Everything hangs off one Rider record. Each source keeps its own ID in a link table, so no data is ever
joined by name.

| Group | Entity | Holds | Main source |
| --- | --- | --- | --- |
| Identity | Rider | One ID, name, date of birth, nation, physiology (FTP, weight over time) | All |
| Identity | Rider source ID | TrainingPeaks, PCS, Strava and sheet IDs and name spellings per rider | Identity service |
| Identity | Team season | Which riders were on the team (or development team) each season | PCS, admin |
| Training | Workout | One activity: date, duration, distance, elevation, TSS, IF, NP, temperature | TrainingPeaks |
| Training | Workout stream | Second-by-second or minute data: power L/R, HR, cadence, speed, GPS, altitude, temperature | TrainingPeaks, FIT |
| Training | Power curve | Best power for each duration per workout and per period, absolute and W/kg | Metrics engine |
| Daily state | Wellness day | HRV, resting HR, sleep, weight, SpO2 and other device data per rider per day | TrainingPeaks |
| Daily state | Questionnaire day | Sleep quality, fatigue, mood, stress, soreness, training satisfaction, travel | Rider app |
| Health | Health event | Injury, illness or crash with dates, body area, severity, days lost | Medical staff |
| Health | Body composition | Lab measurements: skinfolds, fat %, muscle mass | Lab |
| Racing | Race and stage | Calendar, profile, distance, climbing, category, course data | PCS, VeloViewer |
| Racing | Race participation | Rider, role, result, race power, DS rating and rider self-rating | PCS, staff |
| Equipment | Equipment | Bikes, positions and setups per rider over time | Staff |
| App | User, role, permission | Who can see which riders and which data | Admin |
| App | Saved view and chart | Each user's dashboards and custom charts | Users |
| App | Insight | AI outputs with inputs, model version, confidence and staff feedback | AI services |

## Analytics and AI capabilities

Two tiers. Analytics are calculations everyone can check. AI produces predictions and suggestions on
top of them, and staff make the final decisions.

### Analytics (metrics engine)

| Area | Capabilities | Feeds |
| --- | --- | --- |
| Training load | CTL, ATL and TSB per rider, weekly and monthly load, ramp rate, load by zone | Coach dashboard, readiness |
| Power profile | Power duration curve, season bests, W/kg with the weight measured nearest that date, record power profile | Comparisons, radar |
| Benchmarks | Percentiles (p10 to p90) computed from team and World Tour data and refreshed each season | Radar, selection |
| Durability | Power after 2,000 or 3,000 kJ of work compared with fresh power | Race selection, training |
| Technique | L/R balance trends, cadence by gradient and power, climbing vs flat power, pacing and variability index, efficiency (power per heartbeat) | Rider profile, coach feedback |
| Race analysis | Race demands by course type, rider output per race and stage, results versus ratings, team performance by race | Tactics and selection |
| Wellness and health | Questionnaire and HRV trends, links between sleep, load and performance, injury and illness history | Readiness, risk |
| Comparisons | Several riders side by side, and one rider across periods, as in the paper | All views |

### AI services

| Capability | What it does | Data it needs | Kind of model |
| --- | --- | --- | --- |
| Readiness score | Daily readiness per rider, with the reasons behind it | Load, HRV, sleep, questionnaire | Forecasting and classification |
| Injury and illness risk | Flags riders whose pattern looks like past injury or illness build-ups | Load, wellness, health events | Classification, survival models |
| Race selection support | Ranks candidate riders for a race and role, building on Sagi et al. 2024 (cited in the paper) | Power profile, readiness, course, past results | Learning to rank |
| Performance forecast | Expected power curve or race output in the coming weeks | Training history, load plan | Time-series forecasting |
| Anomaly detection | Spots sensor errors, unusual sessions and sudden drops | Streams, workouts | Statistical and unsupervised |
| AI assistant | Answers questions like "who's freshest for a hilly classic" and writes rider and race briefs from live data | All, through the API | Language model with tools, read-only |

Every AI output is stored as an Insight, with its inputs and confidence, so staff can rate it and the
models can be checked over time.

## Migrating the old data

The old data is the most valuable thing the project inherits, so it moves into 2.0 once, cleaned,
rather than being rebuilt. It includes about 124,000 workouts, 2.4 million stream minutes, 32,000
questionnaire days and about 10,000 health records.

1. **Recover 2025 first.** Find a .bak backup or finish the stuck "Restoring" database on the VM, since
   Aug to Nov 2025 data probably exists only there.
2. **Export read-only** from NewVelodromeDatabase (and the recovered copy) into the new raw zone, table
   by table.
3. **Build the rider identity map.** Link TrainingPeaks IDs, PCS IDs and every sheet name spelling to one
   rider, and review unclear matches by hand.
4. **Clean as it loads:**
   - remove duplicate HR rows
   - drop empty and v2 tables
   - recompute GPS minute averages without treating gaps as 0
   - check normalized_workouts_powers before keeping it
5. **Re-pull from TrainingPeaks** where the API allows, to fill gaps and get full-resolution streams.
6. **Reconcile.** Compare counts and totals per rider and season against the old database before the
   old system is switched off.

Secrets found during the review (database password, Google key, TLS key, coach contact details) are
rotated, not migrated.

## Open decisions

Each has a default the draft uses until Roii decides otherwise.

| # | Decision | Default in this draft | Why it matters |
| --- | --- | --- | --- |
| 1 | Who uses it | DS, coaches, analysts, riders, admin | Sets which views and permissions are built first |
| 2 | Which AI comes first | Readiness score, then race selection support, then the assistant | AI depends on clean data, so the order sets the data work |
| 3 | Where it runs | A managed cloud server, not the university VM | Backups, uptime and security, plus whether BGU or the team must approve |
| 4 | Deadline and scope | Not known | Decides how much of the map is in version 1 |
| 5 | Questionnaire | Move from the Google Sheet into the rider app | Ends name mismatches and manual imports |
| 6 | Tech stack | Python (FastAPI) backend, PostgreSQL with TimescaleDB for streams, React with TypeScript frontend | The analysis libraries Velodrome needs are mostly in Python |
| 7 | TrainingPeaks access | Confirm the coach API account still works | It's the main data source |
| 8 | Data ownership | IPT owns the data, and BGU uses it for research | Affects hosting, privacy and what can be published |

Since this draft, the team has settled some of these: the project stays on SQL Server and the
university VM for now (see [CLAUDE.md](../../CLAUDE.md)), and TrainingPeaks access works from the VM (see
[tp-import.md](../data/tp-import.md)).

## Next steps

Each component gets its own short design, one at a time.

- [ ] Review this framework and answer the open decisions
- [ ] Design the data model in detail (tables, fields, IDs)
- [ ] Design data collection and the identity service
- [ ] Design the metrics engine (exact formulas)
- [ ] Design the AI services (inputs, outputs, how they're evaluated)
- [ ] Design the UI (screens per user type)
- [ ] Design platform, security and migration
- [ ] Agree the version 1 scope and build order
