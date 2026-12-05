import uuid

from sqlalchemy.orm import Session

from app.models import ActivityLog


def log_activity(
    db: Session, *, org_id: uuid.UUID, actor_id: uuid.UUID | None, action: str, entity_type: str,
    entity_id: uuid.UUID | None, tender_id: uuid.UUID | None = None, details: dict | None = None,
) -> None:
    db.add(ActivityLog(
        organization_id=org_id, actor_id=actor_id, action=action, entity_type=entity_type,
        entity_id=entity_id, tender_id=tender_id, details=details,
    ))
