"""Tables for the TrainingPeaks importer: token, raw-response log and run log.

See docs/data/tp-ingestion-spec.md (sections 7 and 8).

- tp_auth        the current TP refresh token (one row, id = 1). Secret: make_dev_backup.ps1 empties it.
- tp_raw         one row per TP response; the response body is a gzip file under TP_RAW_DIR
- import_runs    one row per run of the importer (backfill, daily, reload)
- import_chunks  one row per rider x calendar month: the backfill's to-do list and progress
- import_errors  one row per error

Test runs on the VM may have left a tp_auth table behind. If one exists without the columns used
here, the migration stops with a message instead of guessing.

Revision ID: 0002_importer_tables
Revises: 0001_baseline
Create Date: 2026-11-14
"""

from __future__ import annotations

from alembic import op

revision = "0002_importer_tables"
down_revision = "0001_baseline"
branch_labels = None
depends_on = None

TABLES = ("import_errors", "import_chunks", "import_runs", "tp_raw", "tp_auth")


def upgrade() -> None:
    op.execute(
        """
        IF OBJECT_ID(N'dbo.tp_auth', N'U') IS NULL
            CREATE TABLE dbo.tp_auth (
                id                 int            NOT NULL CONSTRAINT PK_tp_auth PRIMARY KEY
                                                  CONSTRAINT CK_tp_auth_one_row CHECK (id = 1),
                refresh_token      nvarchar(max)  NOT NULL,
                access_token       nvarchar(max)  NULL,
                access_expires_at  datetime2(0)   NULL,   -- UTC
                rotated_at         datetime2(0)   NOT NULL -- UTC, when refresh_token was last replaced
            );
        ELSE IF COL_LENGTH(N'dbo.tp_auth', N'refresh_token') IS NULL
             OR COL_LENGTH(N'dbo.tp_auth', N'access_expires_at') IS NULL
             OR COL_LENGTH(N'dbo.tp_auth', N'rotated_at') IS NULL
            THROW 50010, 'dbo.tp_auth already exists with other columns (left by a test run?). Check it, save the token, drop the table and run the migration again.', 1;
        """
    )
    op.execute(
        """
        CREATE TABLE dbo.import_runs (
            run_id          int IDENTITY(1,1) NOT NULL CONSTRAINT PK_import_runs PRIMARY KEY,
            kind            varchar(20)    NOT NULL,      -- backfill / daily / reload
            started_at      datetime2(0)   NOT NULL,      -- UTC
            finished_at     datetime2(0)   NULL,
            status          varchar(20)    NOT NULL,      -- running / done / failed / stopped
            host            nvarchar(100)  NULL,
            args            nvarchar(400)  NULL,
            chunks_done     int            NOT NULL CONSTRAINT DF_import_runs_chunks DEFAULT 0,
            rides_loaded    int            NOT NULL CONSTRAINT DF_import_runs_rides DEFAULT 0,
            metrics_loaded  int            NOT NULL CONSTRAINT DF_import_runs_metrics DEFAULT 0,
            errors          int            NOT NULL CONSTRAINT DF_import_runs_errors DEFAULT 0,
            tp_calls        int            NOT NULL CONSTRAINT DF_import_runs_calls DEFAULT 0,
            message         nvarchar(1000) NULL
        );
        """
    )
    op.execute(
        """
        CREATE TABLE dbo.tp_raw (
            raw_id          bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_tp_raw PRIMARY KEY,
            run_id          int            NULL,
            endpoint        varchar(20)    NOT NULL,      -- workouts / details / meanmaxes / timeinzones / metrics / athletes
            athlete_tp_id   int            NULL,
            workout_tp_id   bigint         NULL,
            range_from      date           NULL,
            range_to        date           NULL,
            fetched_at      datetime2(0)   NOT NULL,      -- UTC
            http_status     smallint       NOT NULL,
            byte_size       int            NULL,          -- uncompressed
            sha256          char(64)       NULL,
            file_path       nvarchar(400)  NULL           -- relative to TP_RAW_DIR
        );
        CREATE INDEX IX_tp_raw_workout ON dbo.tp_raw (workout_tp_id, endpoint) WHERE workout_tp_id IS NOT NULL;
        CREATE INDEX IX_tp_raw_athlete ON dbo.tp_raw (athlete_tp_id, endpoint, range_from);
        """
    )
    op.execute(
        """
        CREATE TABLE dbo.import_chunks (
            chunk_id        int IDENTITY(1,1) NOT NULL CONSTRAINT PK_import_chunks PRIMARY KEY,
            cyclist_id      int            NOT NULL,
            athlete_tp_id   int            NOT NULL,
            month           date           NOT NULL,      -- first day of the calendar month
            range_from      date           NOT NULL,      -- the rider's window inside that month
            range_to        date           NOT NULL,
            status          varchar(20)    NOT NULL,      -- pending / running / done / blocked / failed
            attempts        int            NOT NULL CONSTRAINT DF_import_chunks_attempts DEFAULT 0,
            rides_in_tp     int            NULL,          -- ridden bike workouts TP lists for the range
            rides_loaded    int            NULL,          -- loaded in the last attempt
            rides_skipped   int            NULL,          -- already in the DB and unchanged
            metrics_loaded  int            NULL,
            last_run_id     int            NULL,
            last_error      nvarchar(1000) NULL,
            updated_at      datetime2(0)   NOT NULL,      -- UTC
            CONSTRAINT UQ_import_chunks_rider_month UNIQUE (cyclist_id, month)
        );
        CREATE INDEX IX_import_chunks_status ON dbo.import_chunks (status, month DESC);
        """
    )
    op.execute(
        """
        CREATE TABLE dbo.import_errors (
            error_id        bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_import_errors PRIMARY KEY,
            run_id          int            NULL,
            chunk_id        int            NULL,
            athlete_tp_id   int            NULL,
            workout_tp_id   bigint         NULL,
            stage           varchar(30)    NOT NULL,      -- token / list / download / load / metrics / plan
            message         nvarchar(2000) NOT NULL,
            created_at      datetime2(0)   NOT NULL       -- UTC
        );
        CREATE INDEX IX_import_errors_run ON dbo.import_errors (run_id);
        """
    )


def downgrade() -> None:
    # Drops the run log and the raw-response log (the gzip files on disk stay). tp_auth is kept:
    # it holds the only copy of the live refresh token.
    for table in TABLES:
        if table == "tp_auth":
            continue
        op.execute(f"IF OBJECT_ID(N'dbo.{table}', N'U') IS NOT NULL DROP TABLE dbo.{table};")
