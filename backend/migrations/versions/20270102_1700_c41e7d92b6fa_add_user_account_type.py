"""소비자와 판매자 계정 구분.

Revision ID: c41e7d92b6fa
Revises: ab569d70c601
"""

import sqlalchemy as sa
from alembic import op

revision = "c41e7d92b6fa"
down_revision = "ab569d70c601"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("account_type", sa.Text(), nullable=False, server_default="buyer")
    )
    # 이미 가게가 있는 회원은 판매자다. 나머지는 위의 기본값대로 소비자가 된다
    op.execute(
        "UPDATE users SET account_type = 'seller' WHERE id IN (SELECT user_id FROM seller_stores)"
    )
    op.create_check_constraint(
        op.f("ck_users_account_type"), "users", "account_type IN ('buyer', 'seller')"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_users_account_type"), "users", type_="check")
    op.drop_column("users", "account_type")
