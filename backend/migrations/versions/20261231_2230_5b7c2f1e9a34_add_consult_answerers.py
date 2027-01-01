"""add consult answerers

Revision ID: 5b7c2f1e9a34
Revises: d10995fd2086
Create Date: 2026-12-31 22:30:00

"""

import sqlalchemy as sa
from alembic import op

revision = '5b7c2f1e9a34'
down_revision = 'd10995fd2086'
branch_labels = None
depends_on = None

ANSWERED = " AND (answered_at IS NULL OR claimed_at IS NOT NULL)"
FOLLOW_UP_ANSWERED = " AND (follow_up_answered_at IS NULL OR follow_up_at IS NOT NULL)"


def upgrade() -> None:
    op.add_column('consults', sa.Column('answered_place_id', sa.Uuid(), nullable=True))
    op.add_column('consults', sa.Column('follow_up_vet_name', sa.Text(), nullable=True))
    # 새 칸이 생기기 전에는 첫 답변을 한 병원이 계속 맡았다
    op.execute("UPDATE consults SET answered_place_id = claimed_place_id WHERE answered_at IS NOT NULL")
    op.execute("UPDATE consults SET follow_up_vet_name = vet_name WHERE follow_up_answered_at IS NOT NULL")
    op.create_index(op.f('ix_consults_answered_place_id'), 'consults', ['answered_place_id'], unique=False)
    op.create_foreign_key(op.f('fk_consults_answered_place_id_places'), 'consults', 'places', ['answered_place_id'], ['id'])
    op.drop_constraint(op.f('ck_consults_answered'), 'consults', type_='check')
    op.create_check_constraint(op.f('ck_consults_answered'), 'consults', "num_nulls(answered_place_id, vet_name, vet_answer, answered_at) IN (0, 4)" + ANSWERED)
    op.drop_constraint(op.f('ck_consults_follow_up_answered'), 'consults', type_='check')
    op.create_check_constraint(op.f('ck_consults_follow_up_answered'), 'consults', "num_nulls(follow_up_vet_name, follow_up_answer, follow_up_answered_at) IN (0, 3)" + FOLLOW_UP_ANSWERED)


def downgrade() -> None:
    op.drop_constraint(op.f('ck_consults_follow_up_answered'), 'consults', type_='check')
    op.create_check_constraint(op.f('ck_consults_follow_up_answered'), 'consults', "num_nulls(follow_up_answer, follow_up_answered_at) IN (0, 2)" + FOLLOW_UP_ANSWERED)
    op.drop_constraint(op.f('ck_consults_answered'), 'consults', type_='check')
    op.create_check_constraint(op.f('ck_consults_answered'), 'consults', "num_nulls(vet_name, vet_answer, answered_at) IN (0, 3)" + ANSWERED)
    op.drop_constraint(op.f('fk_consults_answered_place_id_places'), 'consults', type_='foreignkey')
    op.drop_index(op.f('ix_consults_answered_place_id'), table_name='consults')
    op.drop_column('consults', 'follow_up_vet_name')
    op.drop_column('consults', 'answered_place_id')
