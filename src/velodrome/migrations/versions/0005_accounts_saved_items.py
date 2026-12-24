"""Accounts and saved items for the new app (issue #22, docs/plans/accounts-saved-items-plan.md).

users (kept, changed):
- status         new: pending / active. Existing users are active; an old 'pending' role becomes
                 role guest + status pending.
- role           cleaned ('gues' -> 'guest') and checked: admin / coach / guest. Any other value stops
                 the migration (error 50050) instead of guessing.
- email          widened to varchar(254); unique key renamed UQ_users_email.
- password       unchanged: varchar(200) fits a scrypt hash in werkzeug's format (velodrome.accounts).

New tables, one row per item (the old tables held one JSON list per user, and saving over an existing
row was lost):
- user_charts            a user's own chart: name + JSON definition
- user_views             a saved view (tab): name + JSON definition
- user_pinned_cyclists   a pinned rider

Carry-over: pins are copied from pinned_cyclists (rider ids that exist in dbo.cyclists). Charts and
views are not: their JSON follows the old frontend's format. The old tables charts, views and
pinned_cyclists are left untouched.

Revision ID: 0005_accounts_saved_items
Revises: 0004_roster_dev_2024_2026
Create Date: 2026-12-24
"""

from __future__ import annotations

from alembic import op

revision = "0005_accounts_saved_items"
down_revision = "0004_roster_dev_2024_2026"
branch_labels = None
depends_on = None

ROLES = ("admin", "coach", "guest")
STATUSES = ("pending", "active")
NEW_TABLES = ("user_pinned_cyclists", "user_views", "user_charts")

# Copies the old JSON pin lists into one row per pin. Safe to run twice; skips ids that aren't riders.
CARRY_OVER_PINS_SQL = """
INSERT INTO dbo.user_pinned_cyclists (user_id, cyclist_id)
SELECT DISTINCT p.user_id, c.cyclist_id
FROM dbo.pinned_cyclists AS p
CROSS APPLY (SELECT CAST(p.pinned_ids AS nvarchar(max)) AS ids) AS r
-- OPENJSON(NULL) is empty, so a list that isn't JSON is skipped instead of stopping the migration
CROSS APPLY OPENJSON(CASE WHEN ISJSON(r.ids) = 1 THEN r.ids END) AS j
JOIN dbo.cyclists AS c ON c.cyclist_id = TRY_CAST(j.[value] AS int)
JOIN dbo.users AS u ON u.id = p.user_id
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.user_pinned_cyclists AS x WHERE x.user_id = p.user_id AND x.cyclist_id = c.cyclist_id
);
"""


def _sql_list(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{v}'" for v in values)


def upgrade() -> None:
    op.execute(
        """
        IF OBJECT_ID(N'dbo.users', N'U') IS NULL
           OR COL_LENGTH(N'dbo.users', N'email') IS NULL
           OR COL_LENGTH(N'dbo.users', N'password') IS NULL
           OR COL_LENGTH(N'dbo.users', N'role') IS NULL
            THROW 50050, 'dbo.users is missing or lacks email, password or role. Check before migrating.', 1;
        IF COL_LENGTH(N'dbo.users', N'status') IS NOT NULL
            THROW 50051, 'dbo.users already has a status column (left by a test run?). Check it before migrating.', 1;
        IF EXISTS (SELECT 1 FROM dbo.users
                   WHERE role IS NULL OR LTRIM(RTRIM(role)) NOT IN ('admin', 'coach', 'guest', 'gues', 'pending'))
            THROW 50052, 'dbo.users has a role other than admin, coach, guest, gues or pending. Decide first.', 1;
        """
    )

    # Email: the old unique key has a generated name, so find it.
    op.execute(
        """
        DECLARE @uq sysname = (
            SELECT kc.name FROM sys.key_constraints AS kc
            JOIN sys.index_columns AS ic ON ic.object_id = kc.parent_object_id AND ic.index_id = kc.unique_index_id
            WHERE kc.parent_object_id = OBJECT_ID(N'dbo.users') AND kc.type = 'UQ'
              AND COL_NAME(ic.object_id, ic.column_id) = N'email'
              AND (SELECT COUNT(*) FROM sys.index_columns AS ic2
                   WHERE ic2.object_id = kc.parent_object_id AND ic2.index_id = kc.unique_index_id) = 1
        );
        DECLARE @sql nvarchar(400) = N'ALTER TABLE dbo.users DROP CONSTRAINT ' + QUOTENAME(@uq);
        IF @uq IS NOT NULL
            EXEC sys.sp_executesql @sql;
        """
    )
    op.execute("ALTER TABLE dbo.users ALTER COLUMN email varchar(254) NOT NULL;")
    op.execute("ALTER TABLE dbo.users ADD CONSTRAINT UQ_users_email UNIQUE (email);")

    # Status and roles. Separate statements: a new column can't be used in the batch that adds it.
    op.execute(
        "ALTER TABLE dbo.users ADD status varchar(20) NOT NULL CONSTRAINT DF_users_status DEFAULT 'active';"
    )
    # The collation is case-insensitive, so 'Admin ' passed the guard above: store the exact spelling.
    # Every row (a few dozen): comparisons ignore trailing spaces, so a WHERE would miss 'admin '.
    op.execute("UPDATE dbo.users SET role = LOWER(LTRIM(RTRIM(role)));")
    op.execute("UPDATE dbo.users SET status = 'pending', role = 'guest' WHERE role = 'pending';")
    op.execute("UPDATE dbo.users SET role = 'guest' WHERE role = 'gues';")
    # Binary comparison: the app compares exact strings, so the checks must too.
    op.execute(
        f"ALTER TABLE dbo.users ADD CONSTRAINT CK_users_role "
        f"CHECK (role COLLATE Latin1_General_BIN IN ({_sql_list(ROLES)}));"
    )
    op.execute(
        f"ALTER TABLE dbo.users ADD CONSTRAINT CK_users_status "
        f"CHECK (status COLLATE Latin1_General_BIN IN ({_sql_list(STATUSES)}));"
    )

    op.execute(
        """
        CREATE TABLE dbo.user_charts (
            chart_id    int IDENTITY(1,1) NOT NULL CONSTRAINT PK_user_charts PRIMARY KEY,
            user_id     int            NOT NULL CONSTRAINT FK_user_charts_user
                                       REFERENCES dbo.users (id) ON DELETE CASCADE,
            name        nvarchar(100)  NOT NULL,
            definition  nvarchar(max)  NOT NULL CONSTRAINT CK_user_charts_json CHECK (ISJSON(definition) = 1),
            created_at  datetime2(0)   NOT NULL CONSTRAINT DF_user_charts_created DEFAULT SYSUTCDATETIME(), -- UTC
            updated_at  datetime2(0)   NOT NULL CONSTRAINT DF_user_charts_updated DEFAULT SYSUTCDATETIME(), -- UTC
            CONSTRAINT UQ_user_charts_name UNIQUE (user_id, name)
        );
        """
    )
    op.execute(
        """
        CREATE TABLE dbo.user_views (
            view_id     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_user_views PRIMARY KEY,
            user_id     int            NOT NULL CONSTRAINT FK_user_views_user
                                       REFERENCES dbo.users (id) ON DELETE CASCADE,
            name        nvarchar(100)  NOT NULL,
            definition  nvarchar(max)  NOT NULL CONSTRAINT CK_user_views_json CHECK (ISJSON(definition) = 1),
            created_at  datetime2(0)   NOT NULL CONSTRAINT DF_user_views_created DEFAULT SYSUTCDATETIME(), -- UTC
            updated_at  datetime2(0)   NOT NULL CONSTRAINT DF_user_views_updated DEFAULT SYSUTCDATETIME(), -- UTC
            CONSTRAINT UQ_user_views_name UNIQUE (user_id, name)
        );
        """
    )
    op.execute(
        """
        CREATE TABLE dbo.user_pinned_cyclists (
            user_id     int           NOT NULL CONSTRAINT FK_user_pinned_cyclists_user
                                      REFERENCES dbo.users (id) ON DELETE CASCADE,
            cyclist_id  int           NOT NULL CONSTRAINT FK_user_pinned_cyclists_cyclist
                                      REFERENCES dbo.cyclists (cyclist_id),
            pinned_at   datetime2(0)  NOT NULL -- UTC
                                      CONSTRAINT DF_user_pinned_cyclists_pinned DEFAULT SYSUTCDATETIME(),
            CONSTRAINT PK_user_pinned_cyclists PRIMARY KEY (user_id, cyclist_id)
        );
        """
    )
    op.execute(f"IF OBJECT_ID(N'dbo.pinned_cyclists', N'U') IS NOT NULL\nBEGIN\n{CARRY_OVER_PINS_SQL}\nEND;")


def downgrade() -> None:
    # Drops the new tables (items saved in the new app are lost; the old tables were never changed).
    for table in NEW_TABLES:
        op.execute(f"IF OBJECT_ID(N'dbo.{table}', N'U') IS NOT NULL DROP TABLE dbo.{table};")
    op.execute(
        """
        IF EXISTS (SELECT 1 FROM dbo.users WHERE LEN(email) > 40)
            THROW 50053, 'Some emails are over 40 characters, too long for the old column. Not downgraded.', 1;
        """
    )
    op.execute("ALTER TABLE dbo.users DROP CONSTRAINT CK_users_status;")
    op.execute("ALTER TABLE dbo.users DROP CONSTRAINT CK_users_role;")
    # The old app knew pending as a role.
    op.execute("UPDATE dbo.users SET role = 'pending' WHERE status = 'pending';")
    op.execute("ALTER TABLE dbo.users DROP CONSTRAINT DF_users_status;")
    op.execute("ALTER TABLE dbo.users DROP COLUMN status;")
    op.execute("ALTER TABLE dbo.users DROP CONSTRAINT UQ_users_email;")
    op.execute("ALTER TABLE dbo.users ALTER COLUMN email varchar(40) NOT NULL;")
    op.execute("ALTER TABLE dbo.users ADD CONSTRAINT UQ_users_email UNIQUE (email);")
