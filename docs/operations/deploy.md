# Deploying to the VM

> **Staging only for now: push only `-rc` tags.** The new app is being rebuilt from zero and isn't ready for prod.
> A plain version tag on `main` continues to prod, and the TrainingPeaks importer runs from the prod release
> ([importer.md](importer.md)). To try the new app on the VM, see "Trying a version on staging first" below. Prod
> releases resume with [issue #53](https://github.com/Velodrome2026/Velodrome/issues/53).

Velodrome runs on the university VM (`ISE-NODEJS-W15`) in two copies:

| | Address | Port | Who can open it |
|---|---|---|---|
| **prod** | https://velodrome.cs.bgu.ac.il (through Apache, behind the admin password; see [public-site.md](public-site.md)) | 8000 | Anyone with the admin password |
| **staging** | http://127.0.0.1:8001 | 8001 | Only from a browser **on the VM** (Remote Desktop) |

Both copies run the same code from the same release package. Each has its own Windows service,
folder and settings file.

Prod is updated **only** by pushing a version tag on a commit that is on `main`. Nobody copies files to the VM
by hand. Merging a PR deploys nothing; the team decides when a version is ready by tagging it.

## Releasing to prod, step by step

1. **Get the change into `main`.** Branch → pull request → CI green → one review → merge (see the
   [README](../../README.md#how-we-work)).
2. **Pick the version number.** `v<major>.<minor>.<patch>`: raise the patch for fixes (`v0.1.1`) and the minor
   for new features (`v0.2.0`). See the existing tags with `git tag --list "v*"`, or under Releases on GitHub.
3. **Tag the merged commit and push the tag:**
   ```powershell
   git switch main
   git pull
   git tag v0.2.0
   git push origin v0.2.0
   ```
4. **Watch it** under **Actions ▸ Release** on GitHub (about 5 minutes). The run has four jobs:
   ```
   Tests ─► Build release package ─► Deploy to staging ─► Deploy to prod
   ```
   - **Tests:** the same CI as every PR. If anything fails, nothing is deployed.
   - **Build release package:** `velodrome-v0.2.0.zip`, attached to a GitHub Release.
   - **Deploy to staging:** installed on the VM and checked. If the checks fail, staging rolls back and the run
     stops, so **prod isn't touched**.
   - **Deploy to prod:** the **same zip**, installed and checked the same way. If the checks fail, prod rolls back
     to the version it was running.
5. **Check the site:** open https://velodrome.cs.bgu.ac.il (admin login) and look at a page or two. The app
   version is in the run's title. On the VM, `Get-Content C:\VelodromeApp\prod\deployed.log -Tail 3` shows
   what was deployed and when.

If something is wrong after a release, [roll back](#rolling-back) (seconds), then fix it with a new version.
Never move or re-push an existing tag: use the next number.

**Trying a version on staging first:** tag your branch with a suffix, e.g. `v0.2.0-rc.1`. A tag with a
`-` suffix always stops after staging. To deploy that version again by hand, run the `deploy.bat` from its own folder,
`C:\VelodromeApp\staging\releases\<tag>\scripts\`: the one in `C:\VelodromeApp\scripts` comes from the last prod
release, whose checks still need the old app's `/api/seasons`. Open http://127.0.0.1:8001 in a browser on the VM
(Remote Desktop) to look at it.

### What's in the release package

The workflow is [.github/workflows/release.yml](../../.github/workflows/release.yml). The zip holds `wheels\` (our
package and every library, built for Windows and Python 3.13, so the VM installs offline), `web\` (the built web
app), `scripts\` (deploy.ps1 and deploy.bat) and `release.json` (tag, commit, build time). The packaging job runs
on Windows because pip picks each library's dependencies for the platform it runs on.

Each deploy runs the `deploy.ps1` from **its own** zip. A prod deploy also copies its scripts to
`C:\VelodromeApp\scripts`, which is what `deploy.bat` uses for manual rollbacks. A staging-only tag never
changes that folder.

## What the deploy does

[scripts/deploy.ps1](../../scripts/deploy.ps1) runs on the VM, once for staging and once for prod:

1. **Unpack** the release zip into `C:\VelodromeApp\<env>\releases\<tag>\`. If that folder already exists, as in
   a rollback, skip to step 3.
2. **Install:** `pip install` from the wheels inside the zip into the release's own `lib\` folder. No
   internet is needed, and staging and prod get exactly the same files.
3. **Database check** (`python -m velodrome.db.check`) with that environment's settings file. If it fails,
   stop. The running version keeps running.
4. **Switch:** stop the service, point `current` at the new release, start the service.
5. **Smoke checks** for up to 60 seconds: `/api/health` says ok and `/` returns the web app. If one fails, switch
   `current` back to the previous release and restart.
6. **Record** one line in `C:\VelodromeApp\<env>\deployed.log`, and keep the newest 5 releases.

Only one deploy per environment runs at a time (`deploy.lock`).

## Rolling back

On the VM (Remote Desktop or [SSH](vm-ssh.md)):

```powershell
C:\VelodromeApp\scripts\deploy.bat prod v0.0.9
```

This switches prod back to `v0.0.9` in seconds. It works for any of the last 5 releases still in
`C:\VelodromeApp\prod\releases\`. For an older one, re-run its tag's workflow on GitHub.

To see which version is live: `(Get-Item C:\VelodromeApp\prod\current).Target`, or the end of `deployed.log`.

## Layout on the VM

`C:\VelodromeApp` holds only deployed releases. Don't confuse it with `C:\Velodrome`, which is a developer's
git checkout, or `C:\Velodrome Project`, which is the old system. Deploys never touch either of those.

```
C:\VelodromeApp\
  python313\                   Python 3.13 used by all releases
  .env.staging, .env.prod      settings (DB_* and AUTH_SECRET_KEY, see .env.example). Not in git.
  scripts\                     deploy.ps1 + deploy.bat, copied there by every deploy
  staging\  and  prod\
    current                    link to the live release (a junction)
    releases\<tag>\            one folder per release: lib\, web\, wheels\, scripts\, release.json
    service\                   velodrome-api-<env>.exe (WinSW) + velodrome-api-<env>.xml
    logs\                      service output, rotated at 10 MB, 8 files kept
    deployed.log               one line per deploy: time, tag, result, commit
```

| Service | Runs | Definition |
|---|---|---|
| `velodrome-api-staging` | `python313\python.exe -m velodrome.api --port 8001 --no-reload` with `PYTHONPATH=staging\current\lib` | [scripts/vm/velodrome-api-staging.xml](../../scripts/vm/velodrome-api-staging.xml) |
| `velodrome-api-prod` | the same with `--port 8000` | [scripts/vm/velodrome-api-prod.xml](../../scripts/vm/velodrome-api-prod.xml) |

The services set `PYTHONPATH` (the live release's libraries), `VELODROME_ENV_FILE` (which settings file to
load) and `WEB_DIST_DIR` (the built web app),
start with Windows, and restart by themselves after a crash. Python runs as **one process**, with no virtual
environment: a venv on Windows starts a launcher plus a second Python, and WinSW sometimes fails to stop that
pair (found in the first rollback test, 2026-11-14). WinSW is also set to look for child processes *before* stopping Python
(`stopparentprocessfirst=false`); with the default order WinSW 2.12 sometimes reported a failed stop. `deploy.ps1`
waits for the service to stop and its port to be free either way. The API listens on `127.0.0.1` only. Apache is
what serves prod to the internet.

## Sign-in on the VM

Not done yet. What the login (`/api/auth/login`, issue #23) needs, in this order:

1. **Migration `0005_accounts_saved_items`** ([migrations.md](../data/migrations.md#on-the-vm)), as part of the switch
   in [issue #53](https://github.com/Velodrome2026/Velodrome/issues/53). Without it `users.status` is missing and
   signing in answers 503. **Not while the old site is live:** it uses the same `users` table and marks people who
   wait for approval with the role `pending`. The migration turns that role into `guest` and refuses it from then on.
2. **`AUTH_SECRET_KEY`** in `.env.staging` and `.env.prod`, before the release. Use a **different** key in each: both
   use the same database, so with one key a staging token would also work on prod. How to generate one is in
   `.env.example`. Without a key signing in answers 503, but `/api/health` and so the smoke checks still pass.
3. **Write permission for new password hashes: only after the public address has moved to the new app**
   ([issue #53](https://github.com/Velodrome2026/Velodrome/issues/53)):
   ```sql
   GRANT UPDATE ON dbo.users (password) TO velodrome_app;
   ```
   The old site uses the same `users` table and can't read the new hashes, so anyone whose hash was replaced can no
   longer sign in there. That is also true if the public address goes back to the old site later. Until the
   permission is given, people sign in normally, their old hash stays, and the log shows
   `Could not store a new password hash for user <id>`.
4. **Write permission for saved items** (issue #24), any time after step 1; the old site doesn't use these tables:
   ```sql
   GRANT INSERT, UPDATE, DELETE ON dbo.user_views TO velodrome_app;
   GRANT INSERT, UPDATE, DELETE ON dbo.user_charts TO velodrome_app;
   GRANT INSERT, DELETE ON dbo.user_pinned_cyclists TO velodrome_app;
   ```
   Without it, saving a pin, view or graph answers 503 "Database unavailable", and reading them still works. Staging
   and prod use the same database, so what a user saves on staging also shows on prod.
5. **Write permission for sign-up** (issue #50), any time after step 1:
   ```sql
   GRANT INSERT ON dbo.users TO velodrome_app;
   ```
   Without it, asking for an account answers 503 "Database unavailable" and the form says so.
6. **Migration `0006_inactive_accounts` and write permission for the Users page** (issue #90), after step 1:
   ```sql
   GRANT UPDATE ON dbo.users (username, email, role, status) TO velodrome_app;
   GRANT DELETE ON dbo.users TO velodrome_app;
   ```
   `DELETE` is for rejecting a request. Without the permission the page shows the accounts, and every change answers 503
   "Database unavailable". With it, the app's login can change any account's role, so only the server's own checks
   (`require_admin`) stand between a user and the admin role. Without the migration, only deactivating fails.

Failed sign-ins are counted in memory: 5 per email and address, 30 per address, in 15 minutes. Sign-ups are counted
separately: 5 per email and 30 per address, in 15 minutes. Restarting the service clears the counts.

A refused password takes half a second on purpose, so the time doesn't show whether an account exists. On the first
staging release, check that it isn't longer, also with several at once. If the VM needs more, raise
`REFUSAL_SECONDS` in `api/auth.py`. The same goes for a saved sign-up and `SIGNUP_SECONDS`.

### Requests for an account

Not run on the VM yet: it needs step 1 above. The sign-up form saves a request, and nobody is told about it, so look at
the list when somebody says they asked. An admin decides on the Users page of the web app, or with the command below,
which also works without step 6.

**Before approving, check whose password is stored.** The form doesn't check that an email belongs to the person who
typed it. A stranger can ask first with a coach's email and a password of their own; the coach's own request then
changes nothing, and approving would let the stranger in. So asking "did you sign up?" is not enough:

1. Contact the person through a phone number or address the team already has. The name in the list proves nothing: a
   stranger can use a coach's name with a similar address. If the person never asked for an account, reject the request.
2. If they did, let them try to sign in on the site with the password they chose, and ask which email they used:
   - "Your account is waiting for an admin's approval": the stored password is theirs. Approve exactly that address.
   - "Wrong email or password": it may be somebody else's. Reject, and ask them to sign up again. Then repeat this step.

The command: an administrator runs it on the VM, with the same admin login as for migrations:

```powershell
$env:VELODROME_ENV_FILE = "C:\VelodromeApp\.env.migrate"   # admin login, not in git
$env:PYTHONPATH = "C:\VelodromeApp\prod\current\lib"
C:\VelodromeApp\python313\python.exe -m velodrome.accounts.requests list
C:\VelodromeApp\python313\python.exe -m velodrome.accounts.requests approve 'name@example.com' --role coach
C:\VelodromeApp\python313\python.exe -m velodrome.accounts.requests reject 'name@example.com'
```

Keep the single quotes: without them PowerShell can run part of an address as a command. New requests can only have
plain addresses, but older pending accounts were never checked for that: if an address contains a quote or starts with
`-`, don't paste it; ask a developer.

Each run first prints the server and database. The role is required: an admin or coach sees all rider data, a guest none.
Rejecting deletes the request, so the person can ask again. Only pending accounts can be changed with the command.

## Checking on it

```powershell
Get-Service velodrome-api-*                                   # running?
Get-Content C:\VelodromeApp\prod\deployed.log -Tail 5            # last deploys
Get-Content C:\VelodromeApp\prod\logs\velodrome-api-prod.out.log -Tail 50
Invoke-RestMethod http://127.0.0.1:8000/api/health            # what the smoke check sees
```

## Problems

| You see | Cause | Fix |
|---|---|---|
| `failed: database check` in deployed.log | Wrong or expired DB login in `.env.<env>`, or SQL Server down | Fix the settings file, then run the deploy again (re-run the workflow, or `deploy.bat`). |
| `failed: rolled back` | The new version started but a smoke check failed | Read `logs\velodrome-api-<env>.err.log`. The previous version is running again. |
| `Another deploy ... is running` | A deploy was killed halfway | If no deploy is running, delete `C:\VelodromeApp\<env>\deploy.lock`. |
| `Windows service ... is missing` | One-time setup not done | See below. |

## One-time VM setup

Done once by an administrator, step by step, in this order.

1. **Python 3.13 for the services** (done 2026-11-14): the official NuGet package of Python 3.13.17,
   unpacked into `C:\VelodromeApp\python313`. It's used only by the deploy, with no registry, PATH or `py`
   launcher changes, so the old system's Python is untouched. Signature checked (Python Software Foundation).
   To update: unpack a newer `python.<version>.nupkg` (its `tools\` folder) into a new folder, point
   `VELODROME_PYTHON` or the default in deploy.ps1 at it, and redeploy.
2. **Folders and permissions** (done 2026-11-14): `C:\VelodromeApp\{staging,prod}\{releases,service,logs}` and
   `scripts`. Not inheriting from `C:\` (where every user may change files): Administrators and SYSTEM full,
   LOCAL SERVICE (the services' account) read and run, plus change rights on the `logs` and `service` folders.
3. **Database login and settings files** (done 2026-11-14): SQL login `velodrome_app` with a random
   32-character password generated on the VM (never shown). It never expires, is `db_datareader` on
   `NewVelodromeDatabase` only, and isn't sysadmin. `C:\VelodromeApp\.env.staging` and `.env.prod` hold it
   (readable by Administrators, SYSTEM and LOCAL SERVICE only). Staging and prod use the same login
   because version 1 only reads (sign-in, sign-up and saved items need a few writes, see
   [Sign-in on the VM](#sign-in-on-the-vm)). To change the password: `ALTER LOGIN velodrome_app WITH PASSWORD = ...`,
   then update both files and restart both services.
4. **The two services** (done 2026-11-14): WinSW 2.12.0, 64-bit build (`WinSW-x64.exe`). It isn't signed, so its
   SHA-256 `05B82D46…B3A0DA` was checked against Scoop's manifest for that version. Copied as
   `<env>\service\velodrome-api-<env>.exe` next to its XML, then `velodrome-api-<env>.exe install` and
   `sc.exe config velodrome-api-<env> obj= "NT AUTHORITY\LocalService"` (WinSW installs as SYSTEM by default).
   **After changing an XML file:** copy it to the `service` folder and restart that service. **After a WinSW
   reinstall:** run the `sc.exe config` line again, plus the service permissions from step 5.
5. **GitHub runner** (done 2026-11-14): runner 2.338.2 (SHA-256 checked against the release notes) in
   `C:\actions-runner`, registered as `velodrome-vm` (labels `self-hosted, Windows, X64, velodrome-vm`). It runs
   as the Windows service `actions.runner.Velodrome2026-Velodrome.velodrome-vm` under the local account
   `velodrome-deploy`:
   - Not an administrator, in no groups, and can't use Remote Desktop. Its password was generated on the VM
     and only given to the service settings. To change it: reset it, then
     `sc.exe config <runner service> password= <new>`.
   - May read and run `C:\VelodromeApp` (including `python313` and the `.env` files), change
     `C:\VelodromeApp\{staging,prod,scripts}` and `C:\actions-runner`, and start, stop and query the two
     Velodrome services (an extra entry in each service's security descriptor, `sc.exe sdset`). Nothing else.
   - It updates itself when GitHub releases a new runner version.
   - **Remove or re-register:** on GitHub get a code from Settings ▸ Actions ▸ Runners, then in
     `C:\actions-runner` as Administrator run `config.cmd remove --token <code>`, then register again with
     `config.cmd --unattended --url https://github.com/Velodrome2026/Velodrome --token <code> --name velodrome-vm
     --labels velodrome-vm --work _work --runasservice --windowslogonaccount <VM>\velodrome-deploy
     --windowslogonpassword <password>`.
