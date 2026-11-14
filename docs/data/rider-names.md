# Rider names and ids

The team forms (questionnaire, illnesses, injuries, crashes, equipment, race results, coach ratings,
lab tests: the `gs_*` tables) name riders as typed text, not by id: 253 spellings for about 55
riders. The app links that data to riders **only** through two reviewed files. It never joins by name.

| File | What it holds |
|---|---|
| [src/velodrome/data/rider_names.csv](../../src/velodrome/data/rider_names.csv) | Every typed name, the rider it is, and whether that is decided |
| [src/velodrome/data/rider_ids.csv](../../src/velodrome/data/rider_ids.csv) | Riders stored twice in `dbo.cyclists` (an extra id → the main id) |

Both are made by `python -m velodrome.data.match_names` (reads the database, writes the files) and
then checked by a person. Run it again whenever new form data arrives: decisions are kept.

## Riders stored twice

Three riders have two ids: one from their development-team years (roster rows only) and one with all
their TrainingPeaks rides: Marco Frigo, Derek Gee, Mason Hollyman. The tool finds such pairs by same
name **and** same birth date and keeps the id with the TrainingPeaks rides. The app reads the extra
id's roster seasons as the main rider's, and an address with the extra id moves to the main one. To
add a pair by hand, add a line `other_id,rider_id,name,reason`.

## Statuses in rider_names.csv

| Status | Meaning | Used by the app |
|---|---|---|
| `auto` | Certain: same name in any order ("FROOME Chris"), or surname and initial ("Frigo, M") within the rider's seasons | Yes |
| `confirmed` | A person checked it | Yes |
| `review` | A likely match a person should check (see `method` and `note`) | No, until confirmed |
| `not_a_rider` | A team or staff name (e.g. "Jumbo-Visma" in race results) | No |
| `no_match` | No rider in the database has this name | No |

State on 10 Nov 2026: `auto` covers 85% of form rows, `review` 5% (65 names), `no_match` 9% (70 names).

## How to review (about 15 minutes)

1. Open `src/velodrome/data/rider_names.csv` in Excel or Numbers. Filter `status` = `review`.
2. For each row, read `name`, `rider_name`, `method`, `note`, and the dates the name was used
   (`first_date`, `last_date`) against the rider's seasons with us (`rider_team_seasons`).
3. Decide:
   - **Right rider:** change `status` to `confirmed`.
   - **Wrong rider:** put the right rider's id in `rider_id` (it's the number in the rider's address
     in the app, e.g. `/riders/22630`), fix `rider_name`, and set `status` to `confirmed`.
   - **Not a rider:** set `status` to `not_a_rider` and clear `rider_id`.
   - **Not sure:** leave it as `review`.
4. Save as **CSV (UTF-8)**, keep the column names, and commit the file in a pull request.

`method` tells you why it was suggested:

| method | What to check |
|---|---|
| `surname only` | Only one team rider has that surname in those years: usually right |
| `accents lost` | Letters became "?" ("?lvaro Garc?a"): check the rider |
| `close spelling (0.93)` | A typo ("Jakub Fuglsang"); the number is how similar (1 = identical) |
| `shortened name` | The name is cut short ("Tom Van" for Tom Van Asbroeck) |
| `not on our roster` | A rider the database knows, but on none of our rosters (e.g. Domenico Pozzovivo, 2023; signings for 2025). The roster is probably missing them: tell the roster owner |

## Names with no match

The 70 `no_match` names (about 4,600 form rows) are mostly development-team riders from 2022–2025
who are not in `dbo.cyclists` at all (e.g. Carson Mattern, Viggo Moore, Luke Valenti). They can only
be linked after the roster update adds them (see [tp-import.md](tp-import.md)); then run the tool
again and review.
