# Velodrome

Analytics app for the NSN cycling team, built on the existing `NewVelodromeDatabase` (SQL Server).

This guide gets you from zero to a working local copy of the database in about 30 minutes.

---

## 1. Install (once)

| Tool | Link | Check it works |
|---|---|---|
| Git | https://git-scm.com/download/win | `git --version` |
| Python 3.13 | https://www.python.org/downloads/ | `py -3.13 --version` |
| ODBC Driver 18 for SQL Server (x64) | https://learn.microsoft.com/sql/connect/odbc/download-odbc-driver-for-sql-server | `Get-OdbcDriver -Name "ODBC Driver 18*"` |
| Docker Desktop | https://www.docker.com/products/docker-desktop/ | `docker version` |

Open Docker Desktop and wait until it shows **Engine running**.

## 2. Get the code

```powershell
git clone https://github.com/Velodrome2026/Velodrome.git C:\Velodrome
cd C:\Velodrome
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
```

If PowerShell says *running scripts is disabled*, run this once and try again:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

## 3. Create your `.env`

```powershell
Copy-Item .env.example .env
notepad .env
```

Fill in **two** values. Choose your own passwords; they exist only on your computer.

```dotenv
DB_PASSWORD=<choose a password>
MSSQL_SA_PASSWORD=<choose another password>
```

Both need at least 8 characters with an upper-case letter, a lower-case letter, a digit and a symbol.
Avoid `"`, `$`, `` ` `` and `#`. Leave everything else as it is.

## 4. Get the database backup

1. Open the team folder (team members only):
   **https://drive.google.com/drive/folders/1UPLoUGwA-wfYuVIHcDX4sKRQ3nMO9_tB**
2. Download the newest `velodrome_dev_<date>.bak`.
3. Put it in `C:\Velodrome\backups\`.

This backup has the website passwords removed but still contains real rider data.
Never commit it, never share it outside the team. (`backups/` is already ignored by git.)

## 5. Start the database and restore

```powershell
docker compose up -d
.\scripts\restore_db.ps1
```

The first `docker compose up` downloads SQL Server (about 600 MB). The restore takes a few minutes
and needs about 6 GB of free disk space.

## 6. Check that it works

```powershell
python -m velodrome.db.check
```

You should see `SQL Server 2022 Express`, `NewVelodromeDatabase`, `Hebrew_CI_AS`,
and about **22,600 cyclists** and **123,800 workouts**.

```powershell
pytest -m integration
```

All tests should pass. **You're done.**

---

## Everyday use

- Start of the day: open Docker Desktop, then `.\.venv\Scripts\Activate.ps1` in the terminal.
- In VS Code: `Ctrl+Shift+P` → **Python: Select Interpreter** → `.venv`.
- New backup in the team folder? Download it to `backups\` and run `.\scripts\restore_db.ps1` again.
- Tests: `pytest` (unit tests) and `pytest -m integration` (against your local database).
- Work on a branch, open a pull request, never push to `main` directly.

## Problems

| Problem | Fix |
|---|---|
| `docker` is not recognized / cannot connect | Open Docker Desktop and wait for *Engine running* |
| Container is not *healthy* | Wait 30 seconds, then `docker compose ps` |
| `No .bak file in backups` | Step 4: put the `.bak` in `C:\Velodrome\backups\` |
| `Missing environment variables` | Step 3: check your `.env` |
| `Data source name not found` / driver error | Install ODBC Driver 18 (step 1) |
| Container exits right after start | `MSSQL_SA_PASSWORD` is too weak (step 3), then `docker compose down -v` and start again |
| Apple Silicon Mac | Uncomment `platform: linux/amd64` in `docker-compose.yml` and turn on Rosetta in Docker Desktop |

## Using the database in code

```python
from sqlalchemy import text
from velodrome.db import get_session

with get_session() as session:   # commits on success, rolls back on error
    rows = session.execute(text("SELECT TOP 5 full_name FROM cyclists")).all()
```

All settings come from `.env` (see `.env.example` for every variable and what it means).

---

## Maintainer only: refreshing the team backup

Team members never need this.

The maintainer holds the full production backup, restores it locally, then runs
`.\scripts\make_dev_backup.ps1`. The script clears the website passwords (and the TrainingPeaks token),
verifies the result and writes `backups\velodrome_dev_<date>.bak`. Upload only that file to the team folder.
Never share the full production backup.
