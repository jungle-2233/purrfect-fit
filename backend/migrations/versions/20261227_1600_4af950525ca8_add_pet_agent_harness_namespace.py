"""Reserve the PostgreSQL namespace used by the Harness conversation store."""

from alembic import op

revision = "4af950525ca8"
down_revision = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE SCHEMA pet_agent_harness")


def downgrade() -> None:
    # These are the four tables created by PostgresConversationStore 1.0.0 on first use.
    op.execute("DROP TABLE IF EXISTS pet_agent_harness.pet_agent_conv_branches")
    op.execute("DROP TABLE IF EXISTS pet_agent_harness.pet_agent_conv_records")
    op.execute("DROP TABLE IF EXISTS pet_agent_harness.pet_agent_conv_entries")
    op.execute("DROP TABLE IF EXISTS pet_agent_harness.pet_agent_conv_messages")
    op.execute("DROP SCHEMA pet_agent_harness")
