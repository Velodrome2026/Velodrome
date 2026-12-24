# Plan: accounts and saved items (issue #22)

**For:** the team, before the new app's login and saved screens are built.
**Status:** merged in PR #56, migration `0005_accounts_saved_items`. Running it on the VM is a separate step (see Testing).

## What we found (local dev backup, 2026-12-24)

Queried read-only on the restored dev backup 2026-11-14:

- `users`: 21 rows. Roles: admin 3, coach 13, guest 4, `gues` 1 (a typo). No `pending` row.
  `email varchar(40)` carries the only unique key; `password varchar(200)`; `role varchar(200)`; no checks.
  Every password is the backup's scrub marker (`make_dev_backup.ps1`), so no one can sign in locally.
- `charts` (5 rows), `views` (2), `pinned_cyclists` (2): one row per user, the whole list as JSON text.
  The old app sent the whole list on every save; saving over an existing row was lost
  (Feature Review, problem 7).
- Chart lists hold copies of the old built-in charts plus the user's own; views name charts by their old
  title. Both follow the old frontend's format (`multipleLine`, `polar`, metric names like `TSS_actual`).
- Pins: user 2 pins 3 riders (all exist in `cyclists`); user 22 pins none.

## Decisions (defaults, open to change in review)

1. **One row per chart, per view and per pin**, in new tables `user_charts`, `user_views`,
   `user_pinned_cyclists`. Saving one item never rewrites another. Unique name per user for charts and
   views (the old app already refused two views with the same name).
2. **Pending is a status, not a role.** New column `users.status` (`pending` / `active`). Role stays one of
   `admin`, `coach`, `guest` (checked exactly; existing roles are trimmed and lower-cased first). A pending
   user keeps the role an admin will confirm. `gues` becomes `guest`; an old `pending` role becomes role `guest` + status `pending`. Any other role
   stops the migration (no guessing).
3. **Password column unchanged.** `varchar(200)` fits an Argon2id hash (97 characters).
   New hashes are Argon2id, as the spec (p. 9-11) and #23 ask, through the `argon2-cffi` package. Every
   format the old app stored still verifies: scrypt and pbkdf2 (current werkzeug) and the old `sha256$`
   (HMAC-SHA256, werkzeug before 2.3, checked against werkzeug 2.2.3). `needs_rehash` lets the app replace
   them with Argon2id at the next sign-in, so no user needs a new password.
4. **Email widened** to `varchar(254)` (the longest an address can be), unique key renamed `UQ_users_email`.
5. **Carry-over:** pins are copied (they are plain rider ids). Charts and views are **not** copied: their
   format belongs to the old frontend and the new one hasn't defined its own yet. The old tables stay
   untouched, so they can be converted later. Dropping them is a later migration.
6. **Seed command** `python -m velodrome.accounts.seed`: creates or resets one test user per role and one
   pending user (`seed-<role>@velodrome.test`). Refuses any server that isn't local and on Linux (the
   Docker and CI servers are Linux; the VM is Windows).

## Testing

- `pytest`: unit tests for password hashing (Argon2id round trip, werkzeug's scrypt, pbkdf2 and sha256 formats, wrong
  password, unknown format) and the seed command's local-only check; the offline T-SQL render of the
  whole migration chain.
- `pytest -m integration`: on the restored dev backup and on an empty database (CI). Checks the new
  columns and checks, role cleanup, one-row-per-item constraints, cascade delete, pin carry-over and the
  seed users.
- Integration tests also run the real downgrade and upgrade inside a rolled-back transaction, with old
  `gues`, `pending` and `' Admin '` rows, and check that the downgrade refuses emails over 40 characters.
- By hand on the local database: `migrate downgrade 0004_roster_dev_2024_2026`, then `migrate upgrade`.
- Before the VM: read-only `SELECT DISTINCT role FROM dbo.users` and a look at `pinned_cyclists.pinned_ids`
  (the carry-over skips anything that isn't a list of rider ids, without a message).
- On the VM (later, separate step): `migrate upgrade --sql` reviewed, then run with the admin login.
