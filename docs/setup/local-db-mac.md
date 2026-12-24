# Set up the local database (macOS)

The Mac version of [local-db.md](local-db.md). It gets you from zero to a working local copy of the
database. Plan for about 45 minutes; most of it is the one-time SQL Server download.

Tested on an Apple Silicon Mac (M-series) with zsh, November 2026.
On an Intel Mac, skip the Rosetta and `DOCKER_DEFAULT_PLATFORM` steps.

Run every block in the **Terminal** app. When a command asks for a password, it is your Mac
login password; nothing shows while you type it.

---

## 1. Install the tools (once)

**Homebrew** (the Mac installer for developer tools). Skip it if `brew --version` already works.

```zsh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
eval "$(/opt/homebrew/bin/brew shellenv)"
```

**Everything else**:

```zsh
brew install git gh python@3.13 unixodbc powershell
brew tap microsoft/mssql-release https://github.com/Microsoft/homebrew-mssql-release
brew trust microsoft/mssql-release
HOMEBREW_ACCEPT_EULA=Y brew install msodbcsql18 mssql-tools18
softwareupdate --install-rosetta --agree-to-license      # Apple Silicon only
```

| Tool | What it is for | Check it works |
|---|---|---|
| Python 3.13 | runs the project | `python3.13 --version` |
| ODBC Driver 18 | lets Python talk to SQL Server | `odbcinst -q -d` shows `[ODBC Driver 18 for SQL Server]` |
| PowerShell | runs the team's `restore_db.ps1` (it works on Mac) | `pwsh --version` |
| gh | GitHub login for git | `gh --version` |
| Rosetta | runs the Intel-only SQL Server on an Apple chip | (no check needed) |

Notes:
- Newer Homebrew refuses Microsoft's tap until you run `brew trust`. That is expected.
- PowerShell is the `powershell` formula. The old `--cask powershell` no longer exists.

**OpenSSL fix (required).** Homebrew now makes OpenSSL 4 the default, but Microsoft's ODBC Driver 18
only works with OpenSSL 3. The driver always loads `/opt/homebrew/opt/openssl`, so point that
shortcut at OpenSSL 3:

```zsh
brew install openssl@3
ls /opt/homebrew/Cellar/openssl@3/                       # shows the version, e.g. 3.5.9
ln -sfn ../Cellar/openssl@3/<version> /opt/homebrew/opt/openssl
```

Without this, connecting fails with `SSL Provider: [OpenSSL library could not be loaded ...]`.
A later `brew upgrade` can switch the shortcut back to OpenSSL 4; if the error returns, run the
`ln` line again. (Setting `DYLD_FALLBACK_LIBRARY_PATH` does **not** fix it.)

**Docker Desktop**: install it from https://www.docker.com/products/docker-desktop/ (choose the
Apple Silicon or Intel download). Open it and wait for **Engine running**.
On Apple Silicon: Settings → General → turn on **Use Rosetta for x86_64/amd64 emulation on Apple
Silicon** → Apply & restart.

## 2. Log in to GitHub (once)

GitHub does not accept your account password in Terminal. Log in through the browser instead:

```zsh
gh auth login --web --git-protocol https
gh auth setup-git
```

It shows a one-time code and opens the browser. Paste the code and approve.

## 3. Get the code

```zsh
git clone https://github.com/Velodrome2026/Velodrome.git ~/Velodrome
cd ~/Velodrome
git switch hillel/project-setup      # only until the setup is merged into main
python3.13 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
```

Already have the repo? `cd` into it (type `cd `, then drag the folder from Finder into Terminal)
and run `git pull` instead of `git clone`.

The last line should say `Successfully installed ... velodrome-0.1.0`.

## 4. Create your `.env`

```zsh
cp .env.example .env
open -e .env
```

Fill in **two** values, right after the `=`, with no spaces or quotes. Choose your own passwords;
they exist only on your computer. Never paste them into chat.

```dotenv
DB_PASSWORD=<choose a password>
MSSQL_SA_PASSWORD=<choose another password>
```

Both need at least 8 characters with an upper-case letter, a lower-case letter, a digit and a symbol.
Avoid `"`, `$`, `` ` `` and `#`. Leave everything else as it is. Save (⌘S) and close.

To sign in to the web app you also need a signing key. This prints one; put it after `AUTH_SECRET_KEY=`:

```zsh
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Check both passwords are filled in (prints `2` without showing them):

```zsh
grep -cE '^(DB_PASSWORD|MSSQL_SA_PASSWORD)=.+' .env
```

## 5. Get the database backup

1. Open the team folder (team members only):
   **https://drive.google.com/drive/folders/1UPLoUGwA-wfYuVIHcDX4sKRQ3nMO9_tB**
2. Download the newest `velodrome_dev_<date>.zip`.
3. Double-click the ZIP in Finder. Inside is `velodrome_dev_<date>.bak`.
4. Move the `.bak` into the `backups` folder of the repo. Then delete the ZIP.

This backup still contains real rider data. Keep it only in `backups/` (already ignored by git).
Never commit it, never share it outside the team.

## 6. Start the database and restore

```zsh
echo 'export DOCKER_DEFAULT_PLATFORM=linux/amd64' >> ~/.zprofile   # Apple Silicon only, once
export DOCKER_DEFAULT_PLATFORM=linux/amd64                         # Apple Silicon only
docker compose up -d
docker compose ps
```

`DOCKER_DEFAULT_PLATFORM` does the same job as uncommenting `platform: linux/amd64` in
`docker-compose.yml`, without changing a file in the repo. (Uncommenting the line also works.)

The first `docker compose up` downloads SQL Server (about 630 MB; it took over 20 minutes on a home
connection). Wait until `docker compose ps` shows **(healthy)**, then:

```zsh
pwsh ./scripts/restore_db.ps1
```

It ends with `Done. Check the connection with: python -m velodrome.db.check`.

## 7. Check that it works

```zsh
python -m velodrome.db.check
python -m velodrome.db.migrate upgrade
python -m pytest -m integration
python -m velodrome.accounts.seed
```

`migrate upgrade` brings the schema up to date. Only for a backup from 2026-11-14 or before, run
`python -m velodrome.db.migrate stamp 0001_baseline` once first; never on a newer one. `accounts.seed` creates
local test users, because the backup has no usable passwords; it prints their password.

You should see `SQL Server 2022`, `NewVelodromeDatabase`, `Hebrew_CI_AS`, and about
**22,600 cyclists** and **143,400 workouts** (backup of 2026-12-24; newer backups have more).
All tests should pass. **You're done.**

Use `python -m pytest`, not plain `pytest`: if your Mac has another Python installed (for example
3.14 from python.org), plain `pytest` may run with that one and fail with
`No module named 'velodrome'`.

---

## Everyday use

- Start of the day: open Docker Desktop, then in Terminal:
  `cd ~/Velodrome && source .venv/bin/activate`
- In VS Code: `⌘⇧P` → **Python: Select Interpreter** → `.venv`.
- New backup in the team folder? Put the new `.bak` in `backups/` and run
  `pwsh ./scripts/restore_db.ps1 -Force`. All local database changes are lost. Then run `migrate upgrade` and
  `accounts.seed` from step 7 again.
- Tests: `python -m pytest` (unit tests) and `python -m pytest -m integration` (against your local database).
- Work on a branch, open a pull request, never push to `main` directly.
- Stop the database when you don't need it: `docker compose stop` (start again with `docker compose up -d`).

## Problems

| Problem | Fix |
|---|---|
| `brew: command not found` right after installing | Run `eval "$(/opt/homebrew/bin/brew shellenv)"` or open a new Terminal window |
| `Refusing to load formula ... from untrusted tap` | `brew trust microsoft/mssql-release`, then install again |
| `Cask 'powershell' is unavailable` | Use `brew install powershell` (no `--cask`) |
| `Password authentication is not supported` on `git pull` | Step 2 (`gh auth login`) |
| `neither 'setup.py' nor 'pyproject.toml' found` | You are on a branch without the setup files: `git switch hillel/project-setup` (until merged) |
| `failed to connect to the docker API` | Open Docker Desktop and wait for *Engine running* |
| Container is not *healthy* | Wait 30 seconds, then `docker compose ps` |
| Container exits right after start | `MSSQL_SA_PASSWORD` too weak (step 4), then `docker compose down -v` and start again. On Apple Silicon also check Rosetta and `DOCKER_DEFAULT_PLATFORM` |
| `No .bak file in backups` | Step 5: unzip and put the `.bak` in `backups/` |
| `Database ... already exists` | Add `-Force` to replace it (local changes are lost) |
| `Data source name not found` / driver error | `odbcinst -q -d` must list ODBC Driver 18 (step 1) |
| `SSL Provider: [OpenSSL library could not be loaded ...]` | The OpenSSL fix in step 1 (`ln -sfn ../Cellar/openssl@3/<version> /opt/homebrew/opt/openssl`) |
| `No module named 'velodrome'` in pytest | Activate `.venv` and use `python -m pytest` |

## How to remove it

Everything lives in two places: Docker (SQL Server and the database data) and the repo folder.

**Remove the database but keep the tools** (frees about 3 GB):

```zsh
cd ~/Velodrome
docker compose down -v                                   # deletes the container and the database data
docker image rm mcr.microsoft.com/mssql/server:2022-latest
rm backups/*.bak backups/*.zip                           # the rider data backup
```

You can also do this in Docker Desktop: delete `velodrome-mssql` under **Containers**, the
`velodrome_velodrome-mssql-data` volume under **Volumes** and the `mssql/server` image under **Images**.

**Remove the project folder too**: delete the repo folder (this also removes `.venv` and `.env`).
Push any work you want to keep first.

**Remove the tools** (only if nothing else on your Mac uses them):

```zsh
brew uninstall msodbcsql18 mssql-tools18 powershell python@3.13 gh unixodbc
brew untap microsoft/mssql-release
sed -i '' '/DOCKER_DEFAULT_PLATFORM/d' ~/.zprofile
ln -sfn ../Cellar/openssl@4/$(ls /opt/homebrew/Cellar/openssl@4/) /opt/homebrew/opt/openssl   # undo the OpenSSL fix
```

Docker Desktop: quit it, then drag it from Applications to the Trash.
