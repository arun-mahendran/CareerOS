from datetime import datetime

from sqlalchemy import Boolean, DateTime, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin


class PlatformSettings(Base, TimestampMixin):
    __tablename__ = "platform_settings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default="global")
    maintenance_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    maintenance_message: Mapped[str | None] = mapped_column(Text)
    maintenance_return_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    support_email: Mapped[str | None] = mapped_column(String(254))
