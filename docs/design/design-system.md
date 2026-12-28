# Design system

**For:** anyone adding a page or a component to the web app. Read it before you start.

The look follows the Dashboard mockup in the spec (p. 19): near-black ink on white and light grey, with NSN
orange as the accent. The wireframes (p. 25-38) say what each screen contains. Light theme only, for desktop
screens from 1366 px wide.

## Rules

1. **Use tokens, never raw colours or font sizes.** They are in
   [tokens.css](../../frontend/src/design/tokens.css). If a value is missing, add a token.
2. **Orange is for lines and fills, never text.** On white its contrast is about 2.7:1, and text needs 4.5:1.
3. **Never use colour alone.** The open page in the menu also has a white background, bolder text and
   `aria-current`.
4. **One main (ink) button per page.** Every other button is secondary.
5. **Every control has a name and works with the keyboard.** An icon-only button needs `aria-label` and `title`.
6. **Missing is not zero.** Show "No data" or a dash. A line in a chart has a gap. Only the ready-made daily line
   charts (`joinsShortGaps`) cross 1 to 7 missing days, with a thin, light, straight line in the rider's colour. It is
   never dashed (dashes tell riders apart), and is not in the legend, the tooltip, the average, the table or the
   exports of numbers. A band keeps its gaps. Up to 100 days, every day with a value has a marker; over 100, only a
   day alone between two missing days.
7. **Errors say what failed.** Offer "Try again" when trying again can help.
8. **No UI kit.** Use our own components with CSS Modules.

## What exists

| Part | Use it for |
|---|---|
| [Button](../../frontend/src/components/Button.tsx) | Every button with a text label: `primary` or `secondary` |
| [IconButton](../../frontend/src/components/IconButton.tsx) | A small button with only an icon. `label` is its name and tooltip |
| [Select](../../frontend/src/components/Select.tsx) | A menu for choosing one of many, with its label inside the box |
| [DateField](../../frontend/src/components/DateField.tsx) | One day, typed as dd/mm/yyyy or picked in a calendar. Never use `<input type="date">` alone: it follows the browser's language |
| [SegmentedControl](../../frontend/src/components/SegmentedControl.tsx) | Two to four choices side by side, with text or icons |
| [TextField](../../frontend/src/components/TextField.tsx) | One line of typed text, with its label inside the box and an `error` under it |
| [Checkbox](../../frontend/src/components/Checkbox.tsx) | A tick box with its label. |
| [Slider](../../frontend/src/components/Slider.tsx) | A percentage from 0 to 100, with a hint that says what the ends mean |
| [ConfirmDialog](../../frontend/src/components/ConfirmDialog.tsx) | A question before something that can't be undone, or a logout: Cancel, or do it |
| [useModalDialog](../../frontend/src/components/useModalDialog.ts) | A window over the page that saves something: it can't be closed while it saves |
| [LoadingState, EmptyState, ErrorState](../../frontend/src/components/States.tsx) | What an area shows instead of its content |
| [icons](../../frontend/src/components/icons.tsx) | Decorative line icons, always with a label or a named control |
| [AppShell, Header](../../frontend/src/layout) | The frame around every page. Menu items are in `nav.tsx` |
| [RidersLayout](../../frontend/src/layout/RidersLayout.tsx) | Pages with the riders panel (Dashboard, Maps). The panel stays mounted between them |
| [useRiders](../../frontend/src/riders/riders.ts) | The chosen team, season, dates and riders, on every page. A guest has none, so use it only on pages under `RidersLayout`. Each selected rider has a colour number for `--rider-color-1` to `-8`, and a shape for when colours repeat |
| [useStored](../../frontend/src/lib/useStored.ts) | A choice that survives a reload and a logout. It is kept in the browser, one per user: no rider data |
| [useSession](../../frontend/src/session/session.ts) | Who is signed in. Keep a user's data in components inside `SessionProvider`: signing out removes them, and the data with them |
| [useSavedItems](../../frontend/src/saved/savedItems.ts) | The user's pins, views and graphs, loaded right after signing in. It also saves changes to all three. Not for guests, like `useRiders` |
| [charts.ts](../../frontend/src/pages/dashboard/charts.ts) | The 21 ready-made charts: id, name and group. The page's list also holds the user's graphs, as `graph-<id>`. The browser keeps two lists: what is on the page, and what is unticked in ManageGraphs. A saved view stores the page as `shown` and the ticked ones as `available`. Opening it leaves the ticks of own graphs newer than every own graph in it alone |
| [GraphBuilder](../../frontend/src/pages/dashboard/graphs/GraphBuilder.tsx) | The window for a new graph, or to edit one. `definition.ts` turns the form into what is saved, and back. `graphData.ts` turns that into requests and a chart, for the preview and the real graph alike |
| [ManageGraphs](../../frontend/src/pages/dashboard/graphs/ManageGraphs.tsx) | The drawer on the right with My Graphs and Basic Graphs: a tick box, details, edit and delete. A ticked graph has a chip in the configuration panel, and only the chip puts it on the page. `details.ts` writes the details from the same definitions the charts are drawn from |
| [ChartCard](../../frontend/src/charts/ChartCard.tsx) | Every chart: line, scatter, bars, bars over time or radar, with its legend, settings, zoom, states, data table, print and downloads. Get its riders from `useChartRiders()`. Its lines can also be the periods of one rider (`toPeriodLines`), or their metrics (an axis each) or compared ranges (matched by place). All kinds are at `/dev/charts` in development |
| [PowerTable](../../frontend/src/pages/dashboard/PowerTable.tsx) | Riders, or the periods of one rider, by power duration, against a benchmark level. An arrow and bold text say the same as the colour |
| [PowerFilter](../../frontend/src/riders/PowerFilter.tsx) | Riders above a benchmark level, in the riders panel. The durations and percentiles are in `lib/power.ts`, for the radar too |
| [RiderMark](../../frontend/src/riders/RiderMark.tsx) | The rider's colour and shape, always next to the rider's name |
| [MapView](../../frontend/src/pages/maps/MapView.tsx) | A map with riders' places or routes, on OpenStreetMap's images. What it shows must also be in a list or text beside it, because its markers can't be reached with the keyboard |
| [classes.ts](../../frontend/src/riders/classes.ts) | The names and letters of the rider classes. Their colours are `--class-sprinter` and so on: only for the class badge, always with its letter |
| [Popover](../../frontend/src/components/Popover.tsx) | A button that opens a small box: a list of choices, or settings |
| [AdminArea](../../frontend/src/pages/admin/AdminArea.tsx) | Lets only admins into the pages under `/admin`. A new admin page is a route inside it in `App.tsx` and a menu item with `adminOnly` |
| [FormDialog](../../frontend/src/pages/admin/FormDialog.tsx) | A small window with a few fields: Cancel, or save. An error stays in the window |
| [MessagePage](../../frontend/src/pages/MessagePage.tsx) | A page that is only a title and a short message |

A new page needs a route in [App.tsx](../../frontend/src/App.tsx), one `h1`, and a `<title>` of the form
"Name - Velodrome".

The first version's design system, with chart and metric colours, is at the tag `archive/app-v1-2026-12-24`.
