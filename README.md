# Velodrome

Analytics for the NSN cycling team: TrainingPeaks import, team forms and race/roster data,
on top of the existing `NewVelodromeDatabase` (SQL Server).

## Setup (Windows PowerShell)

Prerequisites:
- Python 3.13
- [Microsoft ODBC Driver 18 for SQL Server](https://learn.microsoft.com/sql/connect/odbc/download-odbc-driver-for-sql-server)
  (Mac: `brew tap microsoft/mssql-release; brew install msodbcsql18`)
- Docker Desktop, for the local database

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
Copy-Item .env.example .env   # then fill in the values
```

## Local database (Docker)

Every developer runs SQL Server 2022 Express in Docker, restored from the team's **dev backup**: a
COPY_ONLY `.bak` of the VM database with the secrets removed (user passwords and the TrainingPeaks
token). The file is called `velodrome_dev_<date>.bak` and lives in the team drive folder.
**Never commit it**: it still contains sensitive rider data. `backups/` is git-ignored.

1. In `.env`, set `MSSQL_SA_PASSWORD` (at least 8 characters with upper case, lower case, a digit and a symbol),
   and `DB_PASSWORD`. `MSSQL_COLLATION` defaults to `Hebrew_CI_AS`, which matches the VM (server and database collation were both checked). To verify it again, run on the VM:
   ```sql
   SELECT SERVERPROPERTY('Collation')
   ```
   The server collation matters for temp tables: a mismatch with the database causes
   "cannot resolve the collation conflict" errors.
   The collation is applied only when the container's volume is first created. To change it later,
   run `docker compose down -v` and restore again.
2. Start the server and restore:
   ```powershell
   docker compose up -d
   # copy the .bak from team storage into .\backups\
   .\scripts\restore_db.ps1
   ```
   The restore needs about 6 GB of free disk space: the 3.4 GB log is recreated before it is shrunk.
   The script also creates the `DB_USER` login from `.env` and maps the restored database user to it.
   It restores the newest `.bak` in `backups\`; to pick one, use `-BakFile velodrome_dev_<date>.bak`.
3. Check the connection:
   ```powershell
   python -m velodrome.db.check
   ```

### Dev backup (maintainer only)

**Team members: do not run `scripts/make_dev_backup.ps1`.** Use the ready-made dev backup from the drive folder.

The script exists for whoever refreshes that backup. It must run on the machine that holds the full
production backup (restored with `restore_db.ps1`). It changes only the local container database, never the VM:
it clears the password column in `dbo.users` and deletes the rows in `dbo.tp_auth`, checks that no password is
left, then writes `backups\velodrome_dev_<date>.bak` (COPY_ONLY, with checksum, verified). Upload only that file
to the drive folder. **Never share the full production backup.**

Apple Silicon Macs: uncomment `platform: linux/amd64` in `docker-compose.yml` and turn on Rosetta in Docker Desktop.

Without Docker, use the dev database on the VM over VPN: `DB_HOST=ISE-NODEJS-W15\SQLEXPRESS` with
`DB_PORT` left empty (named instance).

## Configuration

All settings come from environment variables, loaded from `.env`. See `.env.example`.

| Variable | Meaning |
|---|---|
| `DB_HOST`, `DB_PORT` | Server; leave the port empty for a named instance |
| `DB_NAME` | Database, normally `NewVelodromeDatabase` |
| `DB_AUTH` | `sql` (needs `DB_USER`, `DB_PASSWORD`) or `windows` |
| `DB_DRIVER` | Default `ODBC Driver 18 for SQL Server` |
| `DB_TRUST_CERT` | `yes` for self-signed certificates (local container, VM) |
| `DB_ECHO` | `yes` logs every SQL statement |

In code:

```python
from sqlalchemy import text
from velodrome.db import get_session

with get_session() as session:   # commits on success, rolls back on error
    session.execute(text("SELECT 1"))
```

## Tests

```powershell
pytest                    # unit tests; integration tests skip when no DB is configured
pytest -m integration     # only the tests against the configured database
```
