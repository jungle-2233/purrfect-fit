"""allow hospital place services

Revision ID: 52b6676c608d
Revises: aa447ec1fdb0
Create Date: 2027-01-01 21:12:52.887317

"""

from alembic import op

revision = "52b6676c608d"
down_revision = "aa447ec1fdb0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    name = op.f("ck_place_services_service_type")
    op.drop_constraint(name, "place_services", type_="check")
    op.create_check_constraint(
        name, "place_services", "service_type IN ('grooming', 'hotel', 'hospital')"
    )


def downgrade() -> None:
    # 병원 서비스가 남아 있으면 제약 검증이 실패하고 PostgreSQL이 변경을 되돌린다.
    name = op.f("ck_place_services_service_type")
    op.drop_constraint(name, "place_services", type_="check")
    op.create_check_constraint(name, "place_services", "service_type IN ('grooming', 'hotel')")
