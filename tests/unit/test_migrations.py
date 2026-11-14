import io

from alembic import command
from alembic.script import ScriptDirectory

from velodrome.db.migrate import MIGRATIONS_DIR, alembic_config


def test_one_linear_chain_starting_at_baseline():
    script = ScriptDirectory.from_config(alembic_config())
    assert len(script.get_heads()) == 1
    revisions = list(script.walk_revisions())  # head first
    assert revisions[-1].revision == "0001_baseline"
    assert revisions[-1].down_revision is None


def test_revision_files_are_numbered_and_match_their_id():
    for path in (MIGRATIONS_DIR / "versions").glob("*.py"):
        text = path.read_text(encoding="utf-8")
        assert path.name[:4].isdigit(), path.name
        assert f'revision = "{path.stem}"' in text, f"{path.name}: revision id must equal the file name"


def test_offline_upgrade_renders_tsql_without_a_database():
    buffer = io.StringIO()
    command.upgrade(alembic_config(output_buffer=buffer), "head", sql=True)
    sql = buffer.getvalue()
    assert "alembic_version" in sql
    assert "0001_baseline" in sql
