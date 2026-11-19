"""Baseline: the schema of NewVelodromeDatabase as kept from the old system (dev backup 2026-10-25).

This revision changes nothing. An existing database (the VM, a restored dev backup) is marked as
being at this revision with:

    python -m velodrome.db.migrate stamp 0001_baseline

and every later schema change is a new revision on top of it.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-11-14
"""

from __future__ import annotations

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
