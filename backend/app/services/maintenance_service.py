from sqlalchemy.orm import Session

from app.models import PlatformSettings

DEFAULT_MAINTENANCE_MESSAGE = "CareerOS is temporarily unavailable while we make some updates. Please check back soon."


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
