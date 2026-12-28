"""Provision PostgresConversationStore 1.0.0 before the application handles traffic."""

from alembic import op

revision = "8c921b3e6af4"
down_revision = "4af950525ca8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Adopt tables already created on first use at revision 4af950525ca8.
    op.execute("""
        CREATE TABLE IF NOT EXISTS pet_agent_harness.pet_agent_conv_messages (
            sha256 TEXT PRIMARY KEY, message TEXT NOT NULL
        )
    """)
    op.execute("""
        CREATE TABLE IF NOT EXISTS pet_agent_harness.pet_agent_conv_entries (
            id TEXT PRIMARY KEY,
            parent_id TEXT REFERENCES pet_agent_harness.pet_agent_conv_entries (id),
            kind TEXT NOT NULL,
            sha256 TEXT NOT NULL REFERENCES pet_agent_harness.pet_agent_conv_messages (sha256),
            root_id TEXT NOT NULL
        )
    """)
    op.execute("""
        CREATE TABLE IF NOT EXISTS pet_agent_harness.pet_agent_conv_records (
            conversation_id TEXT PRIMARY KEY,
            revision TEXT NOT NULL,
            head_id TEXT REFERENCES pet_agent_harness.pet_agent_conv_entries (id),
            scope TEXT,
            updated_at TIMESTAMPTZ NOT NULL,
            record TEXT NOT NULL,
            title TEXT,
            metadata TEXT
        )
    """)
    op.execute("""
        CREATE TABLE IF NOT EXISTS pet_agent_harness.pet_agent_conv_branches (
            conversation_id TEXT NOT NULL,
            entry_id TEXT NOT NULL REFERENCES pet_agent_harness.pet_agent_conv_entries (id),
            PRIMARY KEY (conversation_id, entry_id)
        )
    """)
    for table, suffix, columns in (
        ("entries", "parent", "parent_id"),
        ("entries", "sha256", "sha256"),
        ("records", "head", "head_id"),
        ("records", "scope", "scope, updated_at DESC"),
        ("records", "updated_at", "updated_at DESC"),
        ("branches", "entry", "entry_id"),
    ):
        op.execute(
            f"CREATE INDEX IF NOT EXISTS pet_agent_conv_{table}_{suffix} "
            f"ON pet_agent_harness.pet_agent_conv_{table} ({columns})"
        )


def downgrade() -> None:
    tables = [
        f"pet_agent_harness.pet_agent_conv_{name}"
        for name in ("branches", "records", "entries", "messages")
    ]
    # Prevent writes between the emptiness check and DROP in this transaction.
    op.execute(f"LOCK TABLE {', '.join(tables)} IN ACCESS EXCLUSIVE MODE")
    has_history = op.get_bind().exec_driver_sql("""
        SELECT EXISTS (SELECT 1 FROM pet_agent_harness.pet_agent_conv_records)
            OR EXISTS (SELECT 1 FROM pet_agent_harness.pet_agent_conv_entries)
            OR EXISTS (SELECT 1 FROM pet_agent_harness.pet_agent_conv_messages)
            OR EXISTS (SELECT 1 FROM pet_agent_harness.pet_agent_conv_branches)
    """).scalar_one()
    if has_history:
        raise RuntimeError("저장된 대화가 있어 다운그레이드를 중단합니다.")

    op.execute(f"DROP TABLE {', '.join(tables)}")
