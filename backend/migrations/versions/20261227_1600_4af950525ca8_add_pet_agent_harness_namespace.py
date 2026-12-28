"""Reserve the PostgreSQL namespace used by the Harness conversation store."""

from alembic import op

revision = "4af950525ca8"
down_revision = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE SCHEMA pet_agent_harness")


def downgrade() -> None:
    # Older installations may already contain tables created by the store.
    op.execute("DROP SCHEMA pet_agent_harness RESTRICT")
