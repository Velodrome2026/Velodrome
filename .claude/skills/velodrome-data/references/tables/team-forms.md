# Team forms (gs_* tables, from the "BGU Data" Google Sheet)

**All gs_* tables identify riders by typed name, not by id.** 90–125 distinct spellings for about
55 riders. Do not join to `cyclists` by name; wait for the name-matching map (version 1, Step 12)
and join through it.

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
