from uuid import UUID, uuid4

from sqlalchemy import ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class PlaceFavorite(Timestamps, Base):
    __tablename__ = "place_favorites"
    __table_args__ = (UniqueConstraint("user_id", "place_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    place_id: Mapped[UUID] = mapped_column(ForeignKey("places.id"))
