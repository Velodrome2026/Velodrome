# What's on the VM, and why

The university VM (`ISE-NODEJS-W15`, Windows 10, reached over the BGU VPN) hosts the database, the live app
and its tooling. This page explains what each part is for, so nothing gets changed or deleted by mistake.
For access, see [vm-ssh.md](vm-ssh.md).

## Why there are two Velodrome folders

| | `C:\Velodrome` | `C:\VelodromeApp` |
|---|---|---|
| **What it is** | A developer's **git checkout** of this repo: a work area | The **deployed app**: what staging and prod actually run |
| **Who changes it** | Team members, freely: switch branches, pull, run scripts, try things | Only the automatic deploy (the GitHub runner) and admins during setup |
| **What's in it** | Source code on any branch, its own `.venv` and `.env` | Finished release packages from tested version tags, the services' settings, Python |
| **Affects the live site?** | **No** | **Yes** |

Think of a restaurant: `C:\Velodrome` is the **kitchen**, where people cook, taste and make a mess.
`C:\VelodromeApp` is the **serving counter**, where only finished plates go.

Running the live site from the work area would cause real problems:

1. **Trying a branch would change the live site.** `git switch my-experiment` in `C:\Velodrome` would instantly
   put untested code in front of users.
2. **Half-finished work would break it.** During a `git pull` or `pip install`, files are partly old and partly
   new. A restart at that moment (a crash, a VM reboot) would start that mix.
3. **No quick way back.** A git folder holds one version at a time. `C:\VelodromeApp` keeps the last 5 releases
   side by side, so going back takes seconds.
4. **Opposite permissions.** The work area must be easy for people to change. The live folder is locked, so
   that only the deploy can change it and the site runs exactly what passed the tests.

So: **work and test in `C:\Velodrome`** (or on your laptop), and **publish by tagging a version**
([deploy.md](deploy.md)). Never copy files into `C:\VelodromeApp` by hand.

## Folders

| Folder | What it is | Touch it? |
|---|---|---|
| `C:\VelodromeApp` | Deployed app: `staging\` and `prod\` (releases, `current` link, logs, services), `python313\` (Python for the app), `scripts\` (deploy scripts), `.env.staging` / `.env.prod` (read-only database login) | Only through [deploy.md](deploy.md) |
| `C:\Velodrome` | Developer checkout of this repo | Yes, it's the work area |
| `C:\actions-runner` | GitHub Actions runner that performs deploys | No (it updates itself) |
| `C:\Apache24` | Web server in front of prod: https, login, maintenance page ([public-site.md](public-site.md)) | Only as described there |
| `C:\Certbot` | HTTPS certificate and its renewal | Only as described in [public-site.md](public-site.md) |
| `C:\Velodrome Project` | The **old** Velodrome (2021–2025). Serves the public site again since 2026-12-06, temporarily ([public-site.md](public-site.md)); its daily import is disabled | Leave it |
| `C:\Apache24*` copies, `C:\Velodrome09062021`, `C:\Velodrome_old_2022`, … | Older copies from previous teams | Leave them |

## Services and scheduled tasks

| Name | What it does | Runs as |
|---|---|---|
| `velodrome-api-prod` | Prod app on `127.0.0.1:8000` (behind Apache; not public while the old site is live) | LOCAL SERVICE |
| `velodrome-api-staging` | Staging app on `127.0.0.1:8001` (only from the VM itself) | LOCAL SERVICE |
| `actions.runner.Velodrome2026-Velodrome.velodrome-vm` | GitHub runner: runs the deploy jobs | `velodrome-deploy` (not an admin) |
| `Apache2.4` | Web server, ports 80 and 443 | SYSTEM |
| `MSSQL$SQLEXPRESS` | SQL Server 2019 Express with `NewVelodromeDatabase` (local connections only) | SYSTEM |
| `sshd` | SSH, key login only, VPN only | SYSTEM |
| Task **Certbot Renew Task** | Renews the HTTPS certificate twice a day when due | SYSTEM |
| Task **updateworkouts** | The **old** system's daily import. **Disabled** (last ran 2026-11-20) | User |
| `ApacheHTTPServer` (disabled) | Leftover second Apache service. Don't enable or start it | — |

## Accounts

| Account | Used for |
|---|---|
| `User` (Windows, admin) | The team's login: Remote Desktop and SSH |
| `velodrome-deploy` (Windows, not admin) | The GitHub runner. May only write to `C:\VelodromeApp\{staging,prod,scripts}` and start/stop the two app services |
| `velodrome_app` (SQL) | The app's database login: **read-only**, `NewVelodromeDatabase` only, password never expires |
| `velodrome` (SQL) | The old system's login, a sysadmin. Don't use it for new code |
| `velodrome` (website) | The shared admin login for https://velodrome.cs.bgu.ac.il ([public-site.md](public-site.md)) |

Passwords are never in git or in docs. They're in the team password manager or in the settings files on the VM.

## Ports

| Port | Who listens | Reachable from |
|---|---|---|
| 80, 443 | Apache | The internet |
| 3389 | Remote Desktop | The internet (BGU firewall) |
| 22 | SSH | BGU VPN only |
| 8000, 8001 | Prod and staging app | The VM itself only |
| SQL Server | Shared memory / named pipes | The VM itself only (TCP is off) |
