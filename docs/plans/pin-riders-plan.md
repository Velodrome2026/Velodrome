# Plan: pin riders to the top of the list (issue #33)

**For:** Roii, who builds #33, and Yuval, whose login page (#25) this needs for the last check.
**Status:** approved by Roii on 2026-12-24. Steps 1 and 2 are written and reviewed. The PR doesn't wait for #25; only the check with a real login does.

**Sources (read on 2026-12-24):** issue #33 and its comment; `docs/acceptance-checklist.md` 3.6, 3.7 and 8.8; the Feature
Review, pages 9, 11, 18, 21 and 41; the old site's public JavaScript; the code on `main` (0d56019).

## Goal

A coach pins the riders they follow. Pinned riders stay at the top of the cyclists panel, in every sort order, on every
page, and after a new login. In the old app, changes to an existing pin list were lost.

## What is already done

The server part came with #24: `GET /api/pins`, `PUT` and `DELETE /api/pins/{rider_id}`. Each pin is its own row, so a
change can't overwrite the others. `tests/integration/test_saved_items_db.py` tests on a real database that pins are saved
and removed, and belong to one user. **No server or database change is needed.** What is left is the web app.

## How it will work

| Case | Result |
|---|---|
| Pin button | At the left of each rider, as in the old app. Outline: not pinned. Filled: pinned. |
| Click on the pin | The rider moves to the top at once, and the change is saved. It doesn't select the rider. |
| Sort by name, A-Z or Z-A | Pinned riders first, in that order; then the others, in that order |
| Sort by selected | Pinned riders first; in both groups, the selected ones come first |
| Saving fails | The rider moves back, and a message says so: "Ben could not be pinned." with the server's reason |
| Double click on a pin | Counts as one click: the row has already moved, and another rider is under the pointer |
| Pinning from far down the list | The list stays where it was scrolled to; an error message stays in view |
| Second click while the first is being saved | Ignored for that rider; other riders can be pinned |
| Pins can't be loaded | The list still works, without pin buttons, and a message offers "Try again" |
| Other team or season | A pin belongs to the rider, so it shows on every roster the rider is on |
| Which riders are selected at the start | Not changed: pins don't select anyone |

The old app put the pinned riders in no reliable order among themselves (its sorting function contradicts itself), so the
first two sort rules are a choice, not a copy.

**Keyboard and screen readers:** the pin is a button of its own, named "Pin Ben", that says whether it is pressed. It keeps
the focus when the rider moves.

## Files (all in `frontend/src/`)

| File | Change |
|---|---|
| `api.ts` | `getPins`, `savePin`; requests that change something and answer without a body |
| `riders/usePins.ts` | New: loads the pins, changes them at once, and undoes a change that wasn't saved |
| `riders/RidersProvider.tsx`, `riders/riders.ts` | Hold the pins above the pages, so that closing the panel doesn't reload them |
| `riders/state.ts` | `sortRiders()` puts pinned riders first |
| `riders/RidersPanel.tsx`, `RidersPanel.module.css` | The pin button and the messages |
| `components/icons.tsx` | A pin icon |
| `test/fakeApi.ts`, `riders/*.test.*` | Pins in the test server, and the tests |

No new package.

## What it depends on

**#25 (login page, Yuval).** Since #24, every endpoint needs a login, but the web app doesn't send one yet. Until #25 is
merged, the app gets "Not signed in" from the real server. So:

- The code and its tests, with the made-up server, can be written now.
- The check in a real browser with a real database waits for #25.
- #25 will also change `api.ts`. Tell Yuval about the new kind of request, so that both send the login in one place.
- When someone else signs in without reloading the page, their pins must be loaded, not the previous user's.

On the VM, saving also needs write permission for the app's database login. That belongs to #53, not here.

## Steps

Each step ends with a short report, and waits for approval before the next.

1. **Pins and order:** the requests, `usePins`, the sort order, and their tests.
2. **Panel:** the button, icon and messages, with screenshots.
3. **After #25:** the check with a real login; then review and PR, when Roii says so.

## Testing

- **Order (unit):** pinned riders on top in all three sort orders; a pinned rider who isn't on the roster changes nothing.
- **Panel (with the made-up server):**
  - pin and unpin; the right request is sent, and the rider's selection stays as it was;
  - a failed save moves the rider back, shows the message, and leaves other pins alone;
  - a double click changes one rider, though the row moves after the first click;
  - several failed saves are all reported;
  - pins that can't be loaded: the list still works, and "Try again" loads them;
  - pins stay when the page, team or season changes, and when the panel is closed;
  - the focus stays on the pin button.
- **Server:** the existing tests in `test_saved_items_db.py`.
- **In a browser, after #25 (checklist 3.7 and 8.8):** on the local database, pin a rider, reload, pin another, reload,
  unpin the first, reload, sign in again: each change is still there. Another user doesn't see them.
- **Commands:** `npm run check`, `npm test`, `pytest`, `pytest -m integration`, and CI.

## Risks

| Risk | What we do |
|---|---|
| #32 (rider classes) changes the same row of the list | Both are ours: build #32 after this one |
| #25 changes `api.ts` at the same time | Agree with Yuval; whoever merges second adapts |
| A narrow panel cuts off long names | Check it with the longest name on the roster |
