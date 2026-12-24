# The public site: Apache, login and HTTPS certificate

How https://velodrome.cs.bgu.ac.il reaches the app, and how to manage its login and certificate. For
releases and the app services, see [deploy.md](deploy.md). For VM access, see [vm-ssh.md](vm-ssh.md).

> **Since 2026-12-06 the public site serves the old Velodrome**, as a temporary step back (state last checked
> 2026-12-08). The rest of this page describes the setup for the new app, which is switched off for now.
>
> - `C:\Apache24\conf\httpd.conf` includes `conf/extra/velodrome-old.conf` instead of `conf/extra/velodrome.conf`.
>   That file exists only on the VM. It runs the old Flask app through `mod_wsgi`; the certificate renewal path and
>   the redirect to https work as described below.
> - The shared admin login is off: the old app has its own login.
> - **To return to the new app:** in `httpd.conf`, put back `Include conf/extra/velodrome.conf` and remove the
>   `velodrome-old.conf` line, then run `httpd.exe -t` and `Restart-Service Apache2.4`. The new app's full Apache
>   config is also saved in `C:\Apache24\conf-backup-2026-12-06-newsite`.

```
Internet ──► Apache on the VM (ports 80 and 443)
               ├─ port 80:  /.well-known/acme-challenge/ (certificate renewal), everything else → 301 to https
               └─ port 443: login (one admin account) ──► prod app on 127.0.0.1:8000
                                                       └─ app down? → maintenance page (503)
```

Set up on 2026-11-14. The old Velodrome's files are untouched, and the Apache config from before that date is in `C:\Apache24\conf-backup-2026-11-14`.

## Login

The whole site (pages and API) is behind **one shared admin login** until the app has its own logins.

**Remove it when the new app goes public** (the `<Location "/">` block in `velodrome.conf`). Both logins use the
`Authorization` header, so Apache would refuse every request that carries the app's own token.

- User name: `velodrome`. The password is in the team password manager. It was generated on the VM and first
  saved to `C:\Users\User\Desktop\velodrome-site-login.txt`; once it's in the password manager, delete that file.
- The accounts file is `C:\Apache24\conf\velodrome.htpasswd` (bcrypt hashes, no plain passwords).
- **Change the password** (on the VM, as Administrator). It takes effect immediately, no restart needed:
  ```powershell
  C:\Apache24\bin\htpasswd.exe -B C:\Apache24\conf\velodrome.htpasswd velodrome
  ```
- **Add a separate account** for someone: the same command with another user name. **Remove one:**
  `htpasswd.exe -D C:\Apache24\conf\velodrome.htpasswd <name>`.

## Map images

The Maps page loads its background from `https://tile.openstreetmap.org`, straight from the user's browser. It needs
no key. OpenStreetMap sees which area is viewed, the user's IP address and our site's address, but no names or
routes. It expects the site's address, which `Referrer-Policy "same-origin"` in `velodrome.conf` hides, so the map
images set their own policy (`frontend/src/pages/maps/MapView.tsx`). If a `Content-Security-Policy` is ever added,
allow that address under `img-src`.

## HTTPS certificate

A Let's Encrypt certificate, renewed by Certbot (`C:\Certbot`) through the scheduled task **Certbot Renew
Task**, twice a day. Renewal starts 30 days before expiry.

- **How it renews:** "webroot". Let's Encrypt fetches a file from
  `http://velodrome.cs.bgu.ac.il/.well-known/acme-challenge/`, which Apache serves from `C:\Certbot\webroot`.
  After a renewal Certbot restarts Apache (`renew_hook` in `C:\Certbot\renewal\velodrome.cs.bgu.ac.il.conf`)
  so it loads the new certificate.
- **Until 2026-11-14 renewal failed every time:** Certbot used "standalone" mode, which needs port 80 for
  itself, and Apache holds port 80. The 22 Oct 2026 certificate was renewed by hand.
- **Check it** (as Administrator; uses Let's Encrypt's test server and doesn't change the real certificate):
  ```powershell
  certbot renew --dry-run --cert-name velodrome.cs.bgu.ac.il
  certbot certificates      # shows the expiry date
  ```
- Logs: `C:\Certbot\log\letsencrypt.log`.

## Apache configuration

| File (on the VM) | In the repo | What it does |
|---|---|---|
| `C:\Apache24\conf\extra\velodrome.conf` | [scripts/vm/apache/velodrome.conf](../../scripts/vm/apache/velodrome.conf) | The two sites (80 and 443): login, proxy, maintenance page, TLS, security headers |
| `C:\Apache24\htdocs\velodrome-maintenance\index.html` | [scripts/vm/apache/maintenance.html](../../scripts/vm/apache/maintenance.html) | Page shown when the app doesn't answer |
| `C:\Apache24\conf\httpd.conf` | (not in the repo) | Includes `velodrome.conf` at the end. The old site's `mod_wsgi` lines are commented out, `mod_headers` is on |
| `C:\Apache24\conf\extra\httpd-ahssl.conf` | (not in the repo) | Global TLS settings. The old site's `<VirtualHost _default_:443>` block is commented out (`#OLD`) |

**Changing the config:** edit the file in the repo, copy it to the VM, then as Administrator:

```powershell
C:\Apache24\bin\httpd.exe -t          # must say "Syntax OK"
Restart-Service Apache2.4             # the site is down for about 2 seconds
```

TLS uses Mozilla's "intermediate" settings (TLS 1.2 and 1.3). The certificate has an ECDSA key, and the global
cipher list offered only ChaCha20 for it on TLS 1.2, which Windows' own TLS (PowerShell, `curl.exe`) can't use.

Logs: `C:\Apache24\logs\velodrome_access.log` and `velodrome_error.log`.

**Switching between the old and the new site** is one `Include` line in `httpd.conf`; see the note at the top.

## Problems

| You see | Cause | Fix |
|---|---|---|
| "Velodrome is not available right now" | The prod app isn't running: no release on `main` yet, a deploy in progress, or the service stopped | `Get-Service velodrome-api-prod`; see [deploy.md](deploy.md) |
| Login box keeps coming back | Wrong password, or the account was removed | Check the password manager; reset with `htpasswd.exe -B` |
| Browser says the certificate expired | Renewal failed | `certbot renew --dry-run` and read `C:\Certbot\log\letsencrypt.log` |
| Site doesn't load at all | Apache stopped, or a config error after a change | `Get-Service Apache2.4`; `httpd.exe -t` |

Also on the VM: a second Apache service called `ApacheHTTPServer` (a leftover from the old setup) uses the same
files. It was disabled on 2026-12-06, after it took the ports first on a reboot. Don't enable or start it, because both can't hold ports 80 and 443 at the same time.
