"""An account can be deactivated (issue #90): users.status also allows `inactive`.

Downgrading turns inactive accounts into pending ones, because the older app would refuse the value and
`active` would let them sign in again.

Revision ID: 0006_inactive_accounts
Revises: 0005_accounts_saved_items
Create Date: 2026-12-28
"""

from __future__ import annotations

from alembic import op

revision = "0006_inactive_accounts"
down_revision = "0005_accounts_saved_items"
branch_labels = None
depends_on = None


def _replace_status_check(*statuses: str) -> None:
    allowed = ", ".join(f"'{s}'" for s in statuses)
    op.execute("ALTER TABLE dbo.users DROP CONSTRAINT CK_users_status;")
    # Binary comparison: the app compares exact strings, so the check must too.
    op.execute(
        f"ALTER TABLE dbo.users ADD CONSTRAINT CK_users_status "
        f"CHECK (status COLLATE Latin1_General_BIN IN ({allowed}));"
    )


def upgrade() -> None:
    _replace_status_check("pending", "active", "inactive")


def downgrade() -> None:
    op.execute("UPDATE dbo.users SET status = 'pending' WHERE status = 'inactive';")
    _replace_status_check("pending", "active")
