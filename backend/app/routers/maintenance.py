from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel, EmailStr, Field, field_validator

from app.routers import AdminUser, DB
from app.services.maintenance_service import get_platform_settings, maintenance_payload

router = APIRouter(tags=["Maintenance"])


class MaintenanceUpdate(BaseModel):
    enabled: bool
    message: str | None = Field(default=None, max_length=280)
    estimated_return_at: datetime | None = None
    support_email: EmailStr | None = Field(default=None, max_length=254)

    @field_validator("message")
    @classmethod
    def clean_message(cls, value: str | None) -> str | None:
        return (value.strip() or None) if value is not None else None

    @field_validator("estimated_return_at")
    @classmethod
    def require_timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("Estimated return time must include a timezone.")
        return value


@router.get("/system/maintenance")
def public_status(db: DB):
    return maintenance_payload(get_platform_settings(db))


@router.get("/admin/settings/maintenance")
def admin_settings(_: AdminUser, db: DB):
    return maintenance_payload(get_platform_settings(db))


@router.put("/admin/settings/maintenance")
def update_admin_settings(body: MaintenanceUpdate, _: AdminUser, db: DB):
    settings = get_platform_settings(db)
    settings.maintenance_enabled = body.enabled
    settings.maintenance_message = body.message
    settings.maintenance_return_at = body.estimated_return_at
    settings.support_email = str(body.support_email).strip() if body.support_email else None
    db.commit()
    db.refresh(settings)
    return maintenance_payload(settings)
