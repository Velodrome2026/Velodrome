# Acceptance checklist

**For:** whoever builds a feature (to know when it is right) and whoever runs the final check (#52).
**When:** read your feature's lines before you build it. Run the whole list on staging before the release.

The goal of this version: **every feature of the old Velodrome, with its bugs fixed.** The UI upgrade comes later, so a
different look is not a failure, but a missing feature is.

Source: the Feature Review PDF of 8 December 2026 (54 pages, "Velodrome (old system) - Feature Reference"). **Page** is
the page of that PDF; **Task** is the GitHub issue that builds it. Lines marked **fix** differ from the old app on purpose.

## How to run it

1. Use three accounts: admin, coach and guest. Locally, `python -m velodrome.accounts.seed` creates them. Do the whole
   list as a coach, then only the lines marked "all roles" as an admin and a guest.
2. Use Chrome, then repeat sections 1, 2 and 5 in Edge.
3. Write the results in #52, not here: the line's number, and pass or fail. Open a bug issue for each failure and
   say whether it blocks the release.
4. Never put rider names, values or screenshots of real data in this file.

## Expected totals

```powershell
python scripts/expected_totals.py                                                    # the riders and periods below
python scripts/expected_totals.py --riders 4935 --start 2024-05-01 --end 2024-05-31   # any others
```

The script works the numbers out straight from the database, without the app's code, and prints them on your computer.
Run it on the same database the app uses. Values may differ in the last shown digit because of rounding.

| Period | What it tests |
|---|---|
| **A.** 1 Mar to 31 May 2024 | Normal use. Rider 22630 has a ride on the last day; rider 4935 has only a planned workout that day, which must not count. None of the three rode in the week of 1 April. |
| **B.** 25 Dec 2023 to 7 Jan 2024 | A range that crosses New Year |
| **C.** 1 Mar to 30 Jun 2023 | Distances change from metres to kilometres on 24-25 March. Riders 22630 and 2581 each have a ride stored twice. Rider 4935 has no rides. |

| Rider id | Why this rider |
|---|---|
| 4935 | Sprinter in A and B. Some rides have no power data. |
| 22630 | Many weigh-ins in 2024. Class changes: Domestique in A, Time trialist in C. |
| 2581 | Only an old weigh-in, so W/kg uses that one. |

## 1. Accounts and login

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 1.1 | Open the site signed out | Login page, without a "Session expired" message (**fix**) | 4, 6 | #25 |
| 1.2 | Sign in as admin, coach and guest | All three get in; the header shows the right name (all roles) | 5, 8 | #23, #25 |
| 1.3 | Sign in with an account whose password is in the old `sha256$` format | It works without a new password (**fix**) | 6 | #23 |
| 1.4 | Sign in with an unknown email, then with a wrong password | The same message both times (**fix**) | 6 | #23 |
| 1.5 | Enter a wrong password many times | Further attempts are refused for a while (**fix**) | 6 | #23 |
| 1.6 | Sign in with a pending account | Refused, with a message that it isn't approved yet | 5 | #23 |
| 1.7 | Fill in the sign-up form | A pending account is saved, and only then a success message appears (**fix**) | 5 | #50 |
| 1.8 | Log out | A question with Cancel and Logout; Logout goes to the login page | 8 | #25 |
| 1.9 | Log out, then sign in as someone else in the same tab | Nothing from the first user is visible (**fix**) | 9 | #25 |
| 1.10 | Open `/api/riders` and every other data address without a login | 401; only login, sign-up and health answer (**fix**) | 47-48 | #24 |
| 1.11 | As a guest, open the dashboard | No rider data, as in the old app, but with a clear message instead of an empty page (**fix**) | 5 | #24, #25 |
| 1.12 | As an admin, open Users | All accounts with name, email, role and status, and the waiting requests apart, above them. Over 20 accounts are split into pages. Searching a name or email and choosing a role narrow the accounts, not the requests | 35 | #90 |
| 1.13 | Approve a waiting request with a role | A role must be chosen first. The person can then sign in, with that role | 35 | #90 |
| 1.14 | Reject a waiting request | A question first. The request is gone, and the person can ask again | 35 | #90 |
| 1.15 | Change the name, email and role of a user who is signed in | The role works at that user's next click; they sign in with the new email | 35 | #90 |
| 1.16 | Deactivate a user who is signed in, then activate them | A question first. They are signed out at the next click and can't sign in, with a clear message. After activating, the same password works | 35 | #90 |
| 1.17 | Deactivate the last active admin, or change their role | Refused, with the reason. Only try it on a local database | 35 | #90 |
| 1.18 | As a coach and as a guest, open `/admin/users`, and ask for `/api/admin/users` | No Users link, a message that only admins can open it, and 403 | 35 | #90 |

## 2. Header, menu and Help

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 2.1 | Look at the header | Team, CDA Lab and BGU logos; the user's name; Logout | 7-9 | #26 |
| 2.2 | Switch between Dashboard and Maps | Both open; team, season and selected riders stay the same (**fix**) | 8, 20 | #26, #31 |
| 2.3 | Open Help from the menu | It opens, and no section is empty (**fix**) | 45 | #49 |

## 3. Cyclists panel

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 3.1 | Open the dashboard for the first time | The current season is chosen, not 2024 (**fix**) | 11, 20 | #31 |
| 3.2 | Choose the main and the development team, and a season back to 2015 | The roster of that team and season | 11 | #27, #31 |
| 3.3 | Change to a roster without the selected riders | The first three riders are selected | 18 | #31 |
| 3.4 | Click a rider twice | Selected, then not; every chart follows | 11 | #31 |
| 3.5 | Choose period C, season 2024 | Rider 4935 is greyed out, not missing (**fix**) | 21 | #27, #31 |
| 3.6 | Sort by name A-Z, Z-A, and by selected | The order changes; pinned riders stay on top. While a power filter is applied, the riders it found come first, and pinned riders are on top inside each part | 11 | #31 |
| 3.7 | Pin a rider, reload, pin another, reload, unpin the first, reload | Each change is still there (**fix**) | 11, 41 | #33 |
| 3.8 | Close and reopen the panel | The charts use the free space; the panel comes back | 9, 11 | #31 |
| 3.9 | Compare the class of the three riders in A, B and C | As the script says; a rider with no rides has no class | 17 | #32 |
| 3.10 | Look at the badges | S blue, P purple, C pink, TT orange, A green, D red, each with a text | 17 | #32 |
| 3.11 | Choose a class | Other riders are greyed; selected riders stay in the charts | 11 | #32 |
| 3.12 | Filter by Metric: a duration, W or W/kg, 3, 6 or 12 months, a percentile | Matching riders move to the top and the others are deselected; each match is above that level (**fix**). The months end today, or on 31 December of a past season; the panel shows the dates | 11, 18 | #41 |
| 3.13 | Filter so that nobody matches, then Reset | A clear message; the roster stays visible (**fix**); Reset restores it | 18 | #41 |
| 3.14 | Click another team or season while a roster is loading | The last click wins (**fix**) | 21 | #31 |
| 3.15 | Choose a class, then click Clear beside the number of selected riders | Nobody is selected, also no greyed rider; the page says "Select a cyclist". Pins, team, season, class and power filter stay | New | #97 |

## 4. Configuration panel

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 4.1 | Open and close the panel | It opens above the charts | 21 | #34 |
| 4.2 | First use | The last 12 weeks; Trainings Total, Average Ride Temperature and Climb Trend are shown | 22, 24 | #34 |
| 4.3 | Choose "Date range", then dates by typing and in the calendar, then another season | Day-first dates; no licence watermark (**fix**). The same days are shown in the year of the new season (**fix**) | 22, 25 | #34 |
| 4.4 | Use the weeks-back slider, 1 to 12, in this season and in season 2024 | This season: the dates end today. 2024: they end on 31 December 2024 (**fix**) | 22 | #34 |
| 4.5 | Choose each "Current type" | 21 charts in all: Training 5, Performance 6, Metrics 9, Rider Comparison 1 | 21 | #34 |
| 4.6 | Click a chart's chip on and off | The chart appears at the top, then disappears | 22 | #34 |
| 4.7 | Choose one, two and three charts per row | The layout changes | 22 | #34 |
| 4.8 | Deselect all riders, then all charts | "Select a cyclist", then "Select a graph" | 24 | #26 |
| 4.9 | Reload the page | Dates, charts and layout are kept (**fix**) | 25 | #34 |

## 5. The chart card

Check each line on a line chart, a bar chart and a radar, where it applies.

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 5.1 | Drag a box on a line chart, then reset | It zooms in and back; bars and radars don't zoom | 26 | #35 |
| 5.2 | Click a rider in the legend | That rider is hidden, then shown | 26 | #35 |
| 5.3 | Point at a day | Every rider's value for that day, with the unit | 26 | #35 |
| 5.4 | Settings: turn on the average line | One line per rider, counting only days with data (**fix**) | 25, 29 | #35 |
| 5.5 | Settings: Group By on Trainings Total; Select Cyclist on a one-rider chart | The chart changes as chosen | 25 | #35 |
| 5.6 | Climb Trend in period A | The week of 1 April is a gap, not a line at the average or at 0 (**fix**) | 29 | #35 |
| 5.7 | Climb Trend in period B | December comes before January, and the year is visible (**fix**) | 29 | #35 |
| 5.8 | Full screen, print, view data table | Each works | 25 | #35, #42 |
| 5.9 | Download PNG, JPEG, PDF, SVG, CSV and Excel with the browser's network tab open | Every file opens; no request goes to another website (**fix**) | 25, 29 | #42 |

## 6. The 21 charts

Compare with `scripts/expected_totals.py` for the three riders, in periods A, B and C. All values come from #29 and #30.

Lines 6.12 to 6.20 and 6.22 are **not in this release**: the questionnaire (#40) is on hold, because the state of the team's
Google Sheets is not known, and the release goes out without it (decided 2026-12-25). In #52 they are not failures. The nine
charts stay in Basic Graphs, say "Not available yet" and can't be switched on.

| # | Chart | Expected | Page | Task |
|---|---|---|---|---|
| 6.1 | Trainings Total | Distance equals the script's total; climb and TSS equal its highest ride | 30, 34 | #36 |
| 6.2 | Average Ride Temperature | A daily average with a band for the day's lowest and highest. Missing days as in 6.3, and the band stays empty on them | 30 | #36 |
| 6.3 | Climb Trend | Daily totals; the highest day matches the script. A thin, light line crosses 1 to 7 missing days; 8 or more are a gap. A missing day says "No data" (**fix**). Up to 100 days, every day with a value has a marker; over 100, only a day alone between two missing days | 30 | #36 |
| 6.4 | Distance Trend | Daily totals in km, in the same range before and after 25 March 2023 (**fix**); the highest day matches. Missing days as in 6.3 | 30, 34 | #36 |
| 6.5 | TSS Weekly Average | Opens without a white page (**fix**); each week matches the script; no value for the week of 1 April 2024 | 30, 34 | #36 |
| 6.6 | Best Powers | Best 5 s, 1 min, 5 min and 20 min match the script in W and W/kg | 30 | #37 |
| 6.7 | Power 5s Sprint | The highest day matches the script; body weight is shown as dots. Missing days as in 6.3 | 29-30 | #37 |
| 6.8 | Power 60s Surge | As 6.7, for 1 min | 30 | #37 |
| 6.9 | Power 5min | As 6.7 | 30 | #37 |
| 6.10 | Power 20min | As 6.7 | 30 | #37 |
| 6.11 | Absolute/Relative Peak Power | 10 durations from 5 s to 3 h, five benchmark bands, one line per rider. The table sorts by column and colours by the chosen percentile. Switching W and W/kg changes both. | 30, 33 | #38 |
| 6.12 | Sleep hours | **Not in this release (2026-12-25, #40 on hold).** Period C has answers for riders 22630 and 2581, and the average matches the script (**fix**) | 30, 33 | #40 |
| 6.13 | Sleep quality | **Not in this release (2026-12-25, #40 on hold).** Period C has values; missing answers are gaps (**fix**, also for 6.14 to 6.20) | 30 | #40 |
| 6.14 | Fatigue sleep more | **Not in this release (2026-12-25, #40 on hold).** As 6.13 | 30 | #40 |
| 6.15 | Fatigue activity desire | **Not in this release (2026-12-25, #40 on hold).** As 6.13 | 30 | #40 |
| 6.16 | Fatigue level today | **Not in this release (2026-12-25, #40 on hold).** As 6.13 | 30 | #40 |
| 6.17 | Mood feeling | **Not in this release (2026-12-25, #40 on hold).** As 6.13 | 30 | #40 |
| 6.18 | Mood train satisfaction | **Not in this release (2026-12-25, #40 on hold).** As 6.13 | 31 | #40 |
| 6.19 | Stress levels | **Not in this release (2026-12-25, #40 on hold).** As 6.13 | 31 | #40 |
| 6.20 | Travel hours | **Not in this release (2026-12-25, #40 on hold).** As 6.13 | 31 | #40 |
| 6.21 | Absolute/Relative Peak Power Per Cyclist | One rider, chosen in the settings, and one line per month (or day, week or year). A month without power data is named, not drawn as 0. With more than 6 periods the latest 6 start on; the legend turns any of them on and off, and the table has them all. Files have the periods that are on, and say how many that is and which have no data | 31 | #39 |
| 6.22 | Any wellness chart, for this month | **Not in this release (2026-12-25, #40 on hold).** It says that the answers end on 14 August 2024 (**fix**) | 34 | #40 |

## 7. The user's own graphs

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 7.1 | Open the builder | Four types: line, bar total, bar time, scatter; 54 metrics, of which the nine questionnaire ones say "Not available yet" and can't be chosen (#40); a live preview on made-up data | 35, 38-39 | #45 |
| 7.2 | Line: one metric, then four | One line per rider; then one rider with an axis per metric | 39 | #45 |
| 7.3 | Line: Average with Add Range | A min-max band; not offered for other summary types | 39 | #45 |
| 7.4 | Line: compare with the same month last year | One rider, one line per period | 39 | #45 |
| 7.5 | Bar total: a metric with Top 3 | The three best days per rider | 39 | #45 |
| 7.6 | Bar time and line: Day, Week, Month and Year | All four work, also Week (**fix**) | 39-40 | #45 |
| 7.7 | Scatter: change the threshold | Lower points really disappear (**fix**) | 39-40 | #45 |
| 7.8 | Tick Configurable | The chart's settings offer the granularity, and for scatter the threshold | 39 | #45 |
| 7.9 | Save a graph, reload | It is under My Graphs (**fix**) | 39, 41 | #44, #45 |
| 7.10 | Save a second graph with the same name | Refused with a message | 38 | #44 |
| 7.11 | Edit a bar graph and a scatter graph | Each opens on its own type and keeps it; the change survives a reload (**fix**) | 40 | #46 |
| 7.12 | Start another new graph | The form is empty (**fix**) | 40 | #45 |
| 7.13 | Open the graph drawer, untick a graph, reload, tick it again | My Graphs and Basic Graphs, with a tick box and details for each. A ticked graph has a chip in the configuration panel. Unticking removes the chip and takes the graph off the page; ticking brings back only the chip | 35 | #46 |
| 7.14 | Delete a graph that a saved view uses | It asks first (**fix**); the view still opens | 39 | #46 |
| 7.15 | Choose the summary type of a power metric | Average, Maximum, Minimum and Count, but no Sum: watts don't add up (**fix**). Distance does offer Sum. | 39 | #44, #45 |

## 8. Saved views

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 8.1 | Save the current charts as a view, reload | The tab is still there (**fix**) | 40-41 | #43 |
| 8.2 | Sign out and in again | Your views are there at once, without a reload (**fix**) | 42 | #25, #43 |
| 8.3 | Open a view | Its charts replace the ones on the page, and its ticked graphs the ones in the panel; own graphs newer than every own graph in the view keep the tick they have; the tab is marked; the tab order stays (**fix**) | 41-42 | #43 |
| 8.4 | Rename a view, also to a name that exists | The first works, the second is refused | 41 | #43 |
| 8.5 | Change the charts of an open view and update it, reload | The change is kept (**fix**) | 42 | #43 |
| 8.6 | Delete a view, reload | It asks first (**fix**), and the view stays deleted | 41 | #43 |
| 8.7 | Make a save fail (stop the API) | An error is shown (**fix**) | 42 | #43 |
| 8.8 | Sign in as another user | Only that user's views, graphs and pins, on screen and through the API (**fix**) | 50 | #24 |

## 9. Maps

| # | Do this | Expected | Page | Task |
|---|---|---|---|---|
| 9.1 | Locations tab with several riders | One marker per rider with a ride with GPS in the last 7 days, with name and time; "no location" for the others (**fix**) | 42, 44 | #47, #48 |
| 9.2 | Workout Routes: 31 May 2024, rider 22630 | One route, with a start marker and an end marker | 44 | #47, #48 |
| 9.3 | Workout Routes: a day this month | The routes of that day | 44 | #47, #48 |
| 9.4 | Look at several routes | No route jumps to 0,0; a route with some missing points is still drawn (**fix**) | 45 | #47 |
| 9.5 | Quick Travel | The map moves to that rider | 44 | #48 |
| 9.6 | Look at the dates, and at the map's position box | Day first (**fix**); longitude, latitude and zoom are shown | 44-45 | #48 |

## 10. The 22 known issues

Every problem in the review's table (pages 50-53), and the line that proves it is fixed.

| Issue | Old problem | Correct behaviour | Proved by |
|---|---|---|---|
| 1 | Old password formats refused | Every active account can sign in with its own password | 1.3 |
| 2 | Saved items need no login | Each user reads and changes only their own items | 1.10, 8.8 |
| 3 | Weekly charts blank the page | Weekly charts and graphs open | 6.5, 7.6 |
| 4 | Maps request fails | Locations and routes are shown | 9.1, 9.2 |
| 5 | Filter by Metric fails | It returns the matching riders, and an error never hides the roster | 3.12, 3.13 |
| 6 | Wellness charts empty | Answers are shown by rider and day | 6.12 to 6.20, 6.22 |
| 7 | Changes to saved items are lost | Every change survives a reload | 3.7, 7.11, 8.5 |
| 8 | Missing days drawn at the average | Missing days are gaps. In the ready-made daily line charts a thin line crosses up to 7 of them, without a value | 5.4, 5.6, 6.2 to 6.4, 6.7 to 6.10 |
| 9 | Guests see empty pages | Guests see a clear message that they have no access to rider data | 1.11 |
| 10 | `/api/callback` is open | The new app has no such address: it answers 404. The old one is closed in #54. | Open `/api/callback` |
| 11 | Exports go to another website | Exports are made in the browser | 5.9 |
| 12 | Each chart request writes rider data to a file | Loading charts creates no file on the server | Look for new files in the app's folder on staging |
| 13 | Secrets in the code | No keys or passwords in the repo or in the built web app | Search the repo and `frontend/dist` |
| 14 | Saved items load before login | They load right after login, and never show for the next user | 1.9, 8.2 |
| 15 | Sign-up form does nothing | A pending account is saved | 1.7 |
| 16 | Last day missing, rides counted twice, metres and km mixed | All totals match the script | 6.1 to 6.6 |
| 17 | Old daily import is broken | The new importer fills TrainingPeaks data every night | Yesterday's rides are in the app |
| 18 | Season jumps back to 2024 | The choice stays | 2.2, 3.1 |
| 19 | Date picker watermark | No watermark | 4.3 |
| 20 | "Session Expired" on a first visit | Shown only when a session really ended | 1.1 |
| 21 | Login reveals who has an account; endless attempts | One message, and a limit on attempts | 1.4, 1.5 |
| 22 | Help page unlinked and partly empty | Linked and complete | 2.3 |

Not copied: the old server functions that no screen used (pages 46-47), and the coach and profile pages, which were never
published. The new user management (1.12 to 1.18) is not a copy of the old one.

Changed on purpose (Roii, 24 December 2026): the chosen season sets the year of the dates. In a past season, "weeks back"
counts from its last day (4.4), and a date range moves to its year when the season is chosen (4.3). In the old app, weeks
back always counted from today.

## Rules kept from the old app

Decided on 24 December 2026: where there was a choice, the new app follows the old one.

| Lines | Rule | Task |
|---|---|---|
| 6.1 | Trainings Total adds up distance, but shows the highest single ride for climb and TSS. | #36 |
| 6.5 | TSS Weekly Average takes the mean of each day's rides, then the mean of the days with a ride. | #36 |
| 3.9 | A rider's class follows the chosen dates. A rider with rides but no power data is a Domestique. | #32 |
| 3.9, 6.6 to 6.11 | W/kg uses the mean of up to three weigh-ins in the four weeks before the ride, else the latest one before it, else the ProCyclingStats profile. | #30 |
| 1.11 | Guests can sign in but get no rider data. | #24 |
| 8.3 | A view keeps only which charts are shown and available, not riders, dates or layout. | #43 |
| 9.1 | "Last known location" is the newest ride with GPS in the last 7 days. | #47 |
| 9.2 | Routes are shown in full, with their start and end points. | #47, #48 |
