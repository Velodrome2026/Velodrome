# Plan: app frame - header, navigation and empty states (issue #26)

**For:** whoever builds #26, and the owners of the issues that plug into it (#25, #31, #34, #48, #49).
**Status:** built on branch `hillel/app-frame`, 2026-12-24. Waiting for review.

**Sources:** issue #26; the spec PDF (submitted 2026-12-10), cited as "spec p.N"; the archived first version,
tag `archive/app-v1-2026-12-24`, cited as "archive". All were read for this plan.

## Goal

A signed-in user sees the same header on every page and can reach every page from it. The Dashboard has its
three areas in place, and tells the user what to do while they are empty. Later issues fill the areas in
without changing the frame.

## What the screens ask for

| Part | Content | Spec |
|---|---|---|
| Header, left | NSN logo, "Velodrome", CDA Lab / BGU logo | S3 item 1, p.27 |
| Header, middle | Text links: Dashboard, Maps, Help. Users (with a lock) for admins only | S3 item 2, p.27; p.23 |
| Header, right | Signed-in user's name, Logout button | S3 item 3, p.27 |
| Dashboard | Riders panel on the left, configuration panel above the charts, chart area | S3 p.27, S4 p.28 |
| Maps | The same riders panel, with the map beside it | S9, p.33 |
| Help, Users | Full width, no riders panel | S10 p.34, S11 p.35 |
| Empty and loading states | "Select a cyclist", "Select a graph", "Loading data...", no filter results | S12, p.36 |

The spec has two pictures of the Dashboard, and they differ:

| | Mockup, p.19 | Wireframe S3, p.27 |
|---|---|---|
| Opens the configuration panel | "Configure" button in a bar above the charts | Round gear button, top right |
| Bar with view, dates and riders | Yes | No |
| CDA Lab logo | No | Yes |
| User | Initials, name and role | "Hello, user_name" |

**The mockup is the visual target** (Hillel, 2026-12-24). It keeps the structure of the old site. Two notes:

- **Configure:** the labelled button from the mockup, although p.23 and p.27 still describe a gear.
- **CDA Lab and BGU logos:** kept beside the app's name, as on p.27 and on the old site. The mockup leaves them out.

## Decisions (defaults, open to change in review)

1. **Reuse the archived foundation, not the archived layout.** `design/tokens.css`, `design/base.css`, `Button`
   and `States` come from the archive, cut to what the frame uses. The shell is new: the old one had a left
   menu, and the new one has a top menu. #57 asks Roii to confirm bringing archived code back per ticket.
2. **NSN look.** Near-black ink for the main button and selected items; orange (`#de8a4e`, sampled from
   the mockup) as the accent. Orange on white has a contrast of about 2.7:1, too low for text, so it is only a
   line or a fill. The current page is also marked by weight, background and `aria-current`.
3. **Light theme only.** The mockup shows no dark theme and no requirement asks for one. Drop the dark tokens.
4. **Desktop only, from 1366 px** (NFR-16, p.21). No phone layout.
5. **The riders panel belongs to a layout shared by Dashboard and Maps**, not to either page. It stays mounted
   when switching between them, which #31 needs to keep the team, season and riders.
6. **Pages that aren't built yet** show a short "This page is not ready yet" message, so navigation can be
   tested now. Each later issue replaces its own.
7. **Users link: built and hidden from non-admins.** Hiding a link is not protection: the server checks the
   role on every request (#24, NFR-9).
8. **Team photo: left out** until someone supplies an approved image file. The header works without it.
9. **Short design doc.** Bring back `docs/design/design-system.md`, cut to the rules, tokens and components
   that exist in the new app.

## Structure

```
frontend/src/
  App.tsx                     routes
  design/                     tokens.css, base.css            (from the archive, recoloured)
  components/                 Button, States, icons           (from the archive, adapted)
  session/session.ts          Session type, context, useSession()
  session/SessionProvider.tsx the fixed development user, until #25
  layout/
    AppShell.tsx              skip link, Header, page outlet
    Header.tsx                logos, MainNav, UserMenu
    nav.tsx                   the menu items, in one list
    RidersLayout.tsx          riders panel slot + outlet      (Dashboard and Maps)
  pages/
    dashboard/DashboardPage.tsx   Configure bar, configuration slot, ChartArea
    dashboard/ChartArea.tsx       picks the empty state, or shows its children
    MessagePage.tsx               title and message: not ready, not found, admins only
  assets/                     nsn-logo, cdalab-logo, bgu-logo
```

| Route | Page | Layout |
|---|---|---|
| `/` | Dashboard | riders panel |
| `/maps` | Maps (not ready, #48) | riders panel |
| `/help` | Help (not ready, #49) | full width |
| `/admin/users` | Users (not ready, no issue yet) | full width, admin only |
| anything else | Not found, with a link to the Dashboard | full width |

### Where the other issues plug in

| Issue | Receives from the frame |
|---|---|
| #25 login | `useSession()` returns `{ user, logout }`, where `user` is `{ name, role }`, or `null` when signed out. #26 supplies a fixed user **in development builds only**; #25 replaces it, and adds the login redirect and the logout confirmation (S12 item 1) |
| #31 riders panel | The panel slot in `RidersLayout`, 272 px wide (the mockup), with its own scroll. Closing and reopening it is #31's work |
| #34 configuration panel | The slot above the charts, and the "Configure" button that opens it |
| #35, #36 onwards | `ChartArea` children, and the shared states |

### States

| State | Text (spec p.36) |
|---|---|
| No rider selected | "Select a cyclist" / "Choose riders in the Cyclists panel to see charts" |
| Riders, but no chart | "Select a graph" / "Open Configure and pick charts from Basic Graphs or My Graphs" |
| Loading | Spinner and "Loading data..." |
| Error | What failed, and "Try again" (from the archive; the spec has no sketch for it) |
| No filter results | "No riders were found for the selected filtering." + "Reset filter": an `EmptyState` with an action, added by #41 |

When neither riders nor charts are selected, the rider message comes first. All states keep the height of the
content they replace, so the page doesn't jump.

## Steps

1. **Branch** `hillel/app-frame` from `main`.
2. **Foundation:** tokens in the NSN colours, base styles, `Button`, the states and their tests.
3. **Frame:** `session`, `nav.tsx`, `Header`, `AppShell`, the routes, and the not-ready and not-found pages.
4. **Dashboard layout:** `RidersLayout`, the configuration slot and `ChartArea` with its empty states.
5. **Logos:** the NSN logo is in the spec's Word file as a 400 x 151 px PNG with transparency, good enough to
   start with. The CDA Lab and BGU logos are the files the old site serves. Ask the team for an NSN SVG.
6. **Docs:** the short design doc, linked from `docs/README.md`.
7. **Check and open the PR** (see Testing).

## Testing

Automated (`npm test`, with `npm run check` and `npm run build`):

- The header shows the user's name. Logout calls the session's `logout`.
- An admin sees Users; a coach and a guest don't, and `/admin/users` doesn't open for them.
- Every item in the menu opens its page and is the only one with `aria-current="page"`.
- An unknown address shows the not-found page. The tab title follows the page.
- The riders panel is on Dashboard and Maps, stays mounted between them, and is absent from Help.
- `ChartArea`: no riders; riders but no charts; both. The error state's "Try again" calls its handler.
- The production build has no fixed development user (search `dist/` for its name).

By hand, in **both Chrome and Edge** at 1366 x 768 and 1440 px wide:

- No sideways scrolling on any page, with a long user name and the Users link showing.
- Keyboard only: the skip link, the menu and Logout are reachable, with a visible focus ring.
- Reload on `/maps` and `/help`: the same page returns. In production the API answers unknown paths with
  `index.html` (`api/app.py`).

## Done when (from #26)

- [ ] Every page is reachable from the navigation.
- [ ] Works in Chrome and Edge on a 1366 px wide screen.

## Not in this issue

Login and the logout dialog (#25), the riders panel's content (#31), the configuration panel's content (#34),
chart cards (#35), the Maps and Help content (#48, #49).

**Missing from the board:** no issue covers the user management screen (S11, p.35) or the feedback screens
(S13 and S14, p.37-38; FR-48 to FR-50). #50 only plans an admin command for approving users. The Users link
will lead to a not-ready page until someone owns S11.

## Open questions

1. Is Roii OK with bringing archived code back per ticket? (Asked in #57.)
2. Who builds S11, S13 and S14? They need issues.
3. Who can supply an SVG of the NSN logo and, if wanted, the team photo?
