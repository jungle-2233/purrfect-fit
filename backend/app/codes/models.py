from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class CommonCode(Base):
    """코드값 하나. 예: CATEGORY / food / 사료"""

    __tablename__ = "common_codes"

    group_code: Mapped[str] = mapped_column(primary_key=True)  # CATEGORY, INGREDIENT
    code: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]
    sort_order: Mapped[int]
