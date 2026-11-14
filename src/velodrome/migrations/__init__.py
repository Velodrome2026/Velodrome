"""Alembic migrations for NewVelodromeDatabase. Run them with: python -m velodrome.db.migrate

They live inside the package (not in a root migrations/ folder) because a release ships only the
velodrome wheel: this way the VM always has the migrations that match the deployed code.
"""
