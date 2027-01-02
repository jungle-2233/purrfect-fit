"""allow foot size conditions

Revision ID: c4e19b7d2f60
Revises: ab569d70c601
Create Date: 2027-01-02 17:30:00.000000

"""

from alembic import op

revision = 'c4e19b7d2f60'
down_revision = 'ab569d70c601'
branch_labels = None
depends_on = None

TABLE = 'product_size_fit_conditions'
NAME = 'ck_product_size_fit_conditions_condition_code'


def upgrade() -> None:
    op.drop_constraint(op.f(NAME), TABLE, type_='check')
    op.create_check_constraint(
        op.f(NAME),
        TABLE,
        "condition_code IN ('recommended_dog_weight_kg', 'max_load_kg',"
        " 'foot_length_cm', 'foot_width_cm')",
    )


def downgrade() -> None:
    # 저장된 신발 치수가 있으면 지우지 않고 여기서 멈춘다.
    op.drop_constraint(op.f(NAME), TABLE, type_='check')
    op.create_check_constraint(
        op.f(NAME), TABLE, "condition_code IN ('recommended_dog_weight_kg', 'max_load_kg')"
    )
