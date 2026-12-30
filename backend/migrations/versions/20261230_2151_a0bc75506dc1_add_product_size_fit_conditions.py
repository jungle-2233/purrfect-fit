"""add product size fit conditions

Revision ID: a0bc75506dc1
Revises: d5c095b0f6fb
Create Date: 2026-12-30 21:51:21.641406

"""

import sqlalchemy as sa
from alembic import op

revision = 'a0bc75506dc1'
down_revision = 'd5c095b0f6fb'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "product_size_fit_conditions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("size_id", sa.Uuid(), nullable=False),
        sa.Column("condition_code", sa.Text(), nullable=False),
        sa.Column("min_value", sa.Numeric(), nullable=True),
        sa.Column("max_value", sa.Numeric(), nullable=True),
        sa.Column("min_inclusive", sa.Boolean(), nullable=True),
        sa.Column("max_inclusive", sa.Boolean(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(max_value IS NULL AND max_inclusive IS NULL) OR "
            "(max_value > 0 AND max_value < 'Infinity' AND max_inclusive IS NOT NULL "
            "AND max_value IS NOT NULL)",
            name=op.f("ck_product_size_fit_conditions_max_bound"),
        ),
        sa.CheckConstraint(
            "(min_value IS NULL AND min_inclusive IS NULL) OR "
            "(min_value > 0 AND min_value < 'Infinity' AND min_inclusive IS NOT NULL "
            "AND min_value IS NOT NULL)",
            name=op.f("ck_product_size_fit_conditions_min_bound"),
        ),
        sa.CheckConstraint(
            "condition_code <> 'max_load_kg' OR (min_value IS NULL AND max_value IS NOT NULL)",
            name=op.f("ck_product_size_fit_conditions_load_upper_bound"),
        ),
        sa.CheckConstraint(
            "condition_code IN ('recommended_dog_weight_kg', 'max_load_kg')",
            name=op.f("ck_product_size_fit_conditions_condition_code"),
        ),
        sa.CheckConstraint(
            "min_value IS NOT NULL OR max_value IS NOT NULL",
            name=op.f("ck_product_size_fit_conditions_has_bound"),
        ),
        sa.CheckConstraint(
            "min_value IS NULL OR max_value IS NULL OR min_value < max_value OR "
            "(min_value = max_value AND min_inclusive AND max_inclusive)",
            name=op.f("ck_product_size_fit_conditions_bound_order"),
        ),
        sa.ForeignKeyConstraint(
            ["size_id"], ["product_sizes.id"],
            name=op.f("fk_product_size_fit_conditions_size_id_product_sizes"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_product_size_fit_conditions")),
        sa.UniqueConstraint("size_id", "condition_code", name=op.f("uq_product_size_fit_conditions_size_id")),
    )

    op.execute("""
        INSERT INTO common_codes (group_code, code, name, sort_order)
        VALUES ('PRODUCT_TAG', 'shoes', '신발', 55),
               ('PRODUCT_TAG', 'collar', '목줄', 56),
               ('PRODUCT_TAG', 'carrier', '이동장·이동가방', 57)
        ON CONFLICT (group_code, code) DO NOTHING
    """)
    # 상품명 대신 증거가 확인된 카탈로그 ID만 보강한다.
    op.execute("""
        UPDATE products AS product
        SET tags = COALESCE(product.tags, '[]'::jsonb) || jsonb_build_array(verified.tag)
        FROM (VALUES
            ('3267bcac-9b4f-43aa-82ce-c3ee471591be'::uuid, 'shoes'),
            ('b287d559-7e8a-418d-b88e-e5cb69066b63'::uuid, 'carrier'),
            ('c536a528-9a17-445b-8cd7-52ad51c749b4'::uuid, 'harness'),
            ('d964b07c-392f-51a8-87d5-2221fc47a69a'::uuid, 'harness'),
            ('53517e93-061d-5db2-9429-01744e01fda8'::uuid, 'harness'),
            ('7d998eea-7b00-5983-abfd-86f49e60811e'::uuid, 'harness'),
            ('64c5de36-7b74-58b7-8c49-437b5f5045c8'::uuid, 'harness'),
            ('ac61955d-ef95-5a5d-a4f0-83affea4e2bb'::uuid, 'harness')
        ) AS verified(id, tag)
        WHERE product.id = verified.id
          AND NOT (COALESCE(product.tags, '[]'::jsonb) ? verified.tag)
    """)


def downgrade() -> None:
    # 사용자가 이후 등록한 품목 태그와 이를 참조하는 공통코드는 보존한다.
    op.drop_table("product_size_fit_conditions")
