from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import PlatformSettings, Role

DEFAULT_MAINTENANCE_MESSAGE = "CareerOS is temporarily unavailable while we make some updates. Please check back soon."


class MaintenanceModeHTTPException(HTTPException):
    def __init__(self, state: dict):
        super().__init__(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=state["message"] or DEFAULT_MAINTENANCE_MESSAGE)
        self.maintenance_state = state


def require_auth_allowed(db: Session, role: Role) -> None:
    state = maintenance_payload(get_platform_settings(db))
    if state["enabled"] and role != Role.ADMIN:
        raise MaintenanceModeHTTPException(state)


def get_platform_settings(db: Session) -> PlatformSettings:
    settings = db.get(PlatformSettings, "global")
    if settings is None:
        settings = PlatformSettings(id="global")
        db.add(settings)
        db.commit()
        db.refresh(settings)
    return settings


def maintenance_payload(settings: PlatformSettings) -> dict:
    return {
        "enabled": settings.maintenance_enabled,
        "message": settings.maintenance_message,
        "estimated_return_at": settings.maintenance_return_at.isoformat() if settings.maintenance_return_at else None,
        "support_email": settings.support_email,
    }
