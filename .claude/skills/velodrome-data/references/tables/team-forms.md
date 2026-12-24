# Team forms (gs_* tables, from the "BGU Data" Google Sheet)

> Code names below (`velodrome.data.*` functions, `src/velodrome/api/*`, `/api/...` addresses) point to the
> first version of the app, removed on 2026-12-24 and kept in the git tag `archive/app-v1-2026-12-24`.
> The definitions and rules still hold. `velodrome.data.names` and `velodrome.data.identity` still exist.

**All gs_* tables identify riders by typed name, not by id.** 90–125 distinct spellings for about
55 riders. Never join to `cyclists` by name: use `velodrome.data.names.name_map()` (the reviewed
`rider_names.csv`, statuses auto and confirmed). In `rider_names.csv` the `tables` column names each
spelling's tables without the `gs_rider_` / `gs_` prefix (`responses`, `coach_responses`, `weights`).

| Table | Grain | Period | Holds |
|---|---|---|---|
| `gs_rider_responses` | rider-name × day | Dec 2021 – 14 Aug 2024 | daily questionnaire: sleep hours and quality, fatigue (3 items), mood, training satisfaction, stress (0–10), travel hours. 100% filled |
| `gs_coach_responses` | coach × rider-name × week | Sep 2022 – Jan 2025 | `condition` rating |
| `gs_race_results` | rider-name × race | Jan 2022 – Feb 2025 | result, UCI points, GC, race power per duration (W and W/kg), DS ratings (fitness, race IQ, health, attitude), rider self-ratings |
| `gs_rider_illnesses` / `_injuries` / `_crashes` | rider-name × event | Dec 2021 – Oct 2024 | item, score, disruption |
| `gs_rider_equipments` | rider-name × issue | Dec 2022 – Oct 2024 | item, resolved, disruption |
| `gs_rider_weights` | name × lab test | Oct 2019 – Jul 2023 | body composition: skinfolds, fat %, muscle mass |

- Dates are `date_` (date only, no time). Match to rides by calendar day, never by datetime.
- `gs_rider_responses_v2` is an empty copy: ignore.

## Daily questionnaire and coach ratings (rules in `src/velodrome/data/questionnaire.py`)

- One row per spelling and day. Two spellings of one rider on one day: average.
- Seven 0–10 sliders (decimals allowed) that start at 5, so 5.0 is the most common answer.
- **10 is the good end on every question** (worked out from the answers; the wording isn't stored).
  The API and UI name them that way:

  | Column | API key / label |
  |---|---|
  | `sleep_quality` | `sleep_quality` / Sleep quality |
  | `fatigue_sleep_more` | `rested` / Rested |
  | `fatigue_activity_desire` | `desire_to_train` / Desire to train |
  | `fatigue_level_today` | `freshness` / Freshness (10 = fresh) |
  | `mood_feeling` | `mood` / Mood |
  | `mood_train_satisfaction` | `training_satisfaction` / Training satisfaction |
  | `stress_level` | `calm` / Calm (10 = no stress) |

- `mood_train_satisfaction` = 0 is a blank (1,043 rows, ten times the count at 0.5 or 1). All seven
  at 0 (3 rows): an empty submission, dropped.
- `sleep_hours`: keep 2–14 (values up to 31). `sleep_fall_asleep` / `sleep_wake_up` are text like
  "11:00 PM". `travel_hours` 0–24.
- `team`: PRT, WT, CT, Conti, plus one `admin` row. Not used (the roster decides the team).
- Coach ratings (`gs_coach_responses.condition`): weekly, dated on the Monday; 0 = not rated (12%);
  64 rider-weeks rated by two coaches (average them). Coach names are "SURNAME First"; two coaches
  have two spellings (`COACH_NAMES`).
- Coverage: questionnaire Dec 2021 – 14 Aug 2024 (2023 best: about 8,500 answered days for the main
  team); coach ratings Sep 2022 – Jan 2025.

## Illnesses, injuries, crashes, equipment (rules in `src/velodrome/data/health.py`)

- **Daily reports, not events**: one row per rider, day and item (a 5-day sore throat is 5 rows).
  Group reports of one kind at most 2 days apart into an episode that lists its items.
- **The form changed in autumn 2022** (last old row 16 Oct, first new row 2 Dec 2022):
  - items: old camelCase ("soreThroat", "shoulderRight"), new words ("Sore Throat", "Right
    Shoulder"); normalise with `normalise_item()`. Many items are free text.
  - **score direction flips**: old form 10 = recovered (rises during episodes), new form 10 = worst
    (falls). Use `severity()`: 0 none – 10 worst for both. One illness score of 20: invalid.
  - `disrupt` (training disrupted, yes/no) exists only in the new form; blank before.
- Crashes: one row per crash, item always "Crash"; the score's direction can't be checked: don't use.
- Equipment: no score; `resolved` and `disrupt` yes/no.
- Medical free text ("perianal abscess", "Broken collarbone…"): sensitive. Staff only; when the app
  gets logins, restrict health to staff roles.
- Coverage: Dec 2021 – Oct 2024. 2022–2024 main team: about 2,000 episodes.

## Race results (rules in `src/velodrome/data/races.py`, API in `src/velodrome/api/races.py`)

- One row per rider and race day; only the days staff entered (not the full calendar). 2023 is the
  best-covered season (1,245 rows); 2025 has Jan–Feb only.
- `race` = "Base name | Stage N (ITT)" / "| Prologue" (stage 0) / a one-day name. Edition = base
  name + season; the URL slug comes from the base name. `html.unescape` the name ("&#039;"); some
  names lost accents ("Crit?rium du Dauphin?") and are shown as stored.
- 0 = not filled for rank, GC rank, ratings, power and ride numbers. A placed rider with `gap` 0
  finished on the winner's time ("s.t."). `status`: F, DNF, DNS, OTL.
- Ratings 0–5: DS fitness, race IQ, health, attitude, `ds_expectations` Below/Met/Above; rider's own
  fitness, performance, plan execution.
- Team names typed as riders (e.g. "Team Soudal - Quick-Step Devo" on a TTT) are `not_a_rider` in
  rider_names.csv and left out. Unmatched rider names (12% of rows) are shown as typed, unlinked.
