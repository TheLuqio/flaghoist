"""Changes to projects and flags. Every change also writes an audit entry."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from flaghoist.config import settings
from flaghoist.models import AuditEntry, Environment, Flag, FlagSettings, Project, User
from flaghoist.schemas import (
    ConditionModel,
    FlagCreate,
    FlagRules,
    RuleModel,
    SdkFlag,
    SdkFlags,
    SettingsUpdate,
)
from flaghoist.security import new_sdk_key

ENVIRONMENTS = (("development", "Development"), ("production", "Production"))
MAX_PROJECTS = 10
MAX_FLAGS = 100


def record(
    db: Session,
    project: Project,
    actor: User,
    action: str,
    *,
    flag: str | None = None,
    environment: str | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditEntry(
            project_id=project.id,
            actor=actor.label,
            action=action,
            flag_key=flag,
            environment_key=environment,
            before=before,
            after=after,
        )
    )


def create_project(db: Session, owner: User, name: str) -> Project:
    # Locking the owner makes two requests at the same time count one after the other.
    db.execute(select(User.id).where(User.id == owner.id).with_for_update())
    count = db.scalar(select(func.count()).where(Project.owner_id == owner.id)) or 0
    if count >= MAX_PROJECTS:
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"You can have up to {MAX_PROJECTS} projects."
        )
    project = Project(owner_id=owner.id, name=name)
    project.environments = [
        Environment(key=key, name=label, position=position, sdk_key=new_sdk_key(key))
        for position, (key, label) in enumerate(ENVIRONMENTS)
    ]
    db.add(project)
    db.flush()
    record(db, project, owner, "project_created", after={"name": name})
    return project


def bump_revisions(db: Session, project: Project) -> None:
    """Mark every environment as changed. This also locks them until the commit."""
    ids = db.scalars(
        select(Environment.id)
        .where(Environment.project_id == project.id)
        .order_by(Environment.position)
        .with_for_update()
    ).all()
    db.execute(
        update(Environment)
        .where(Environment.id.in_(ids))
        .values(revision=Environment.revision + 1)
        .execution_options(synchronize_session=False)
    )


def create_flag(db: Session, project: Project, actor: User, data: FlagCreate) -> Flag:
    bump_revisions(db, project)
    count = db.scalar(select(func.count()).where(Flag.project_id == project.id)) or 0
    if count >= MAX_FLAGS:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A project can have {MAX_FLAGS} flags.")
    flag_id = db.scalar(
        insert(Flag)
        .values(id=uuid.uuid4(), project_id=project.id, key=data.key, description=data.description)
        .on_conflict_do_nothing(index_elements=["project_id", "key"])
        .returning(Flag.id)
    )
    if flag_id is None:
        raise HTTPException(status.HTTP_409_CONFLICT, f"There is already a flag called {data.key}.")
    # New flags start switched off everywhere, so creating one never changes a live app.
    db.add_all(
        FlagSettings(flag_id=flag_id, environment_id=environment.id, rules=[])
        for environment in project.environments
    )
    record(db, project, actor, "flag_created", flag=data.key, after=data.model_dump())
    db.flush()
    return db.get_one(Flag, flag_id)


def delete_flag(db: Session, project: Project, actor: User, flag: Flag) -> None:
    bump_revisions(db, project)
    record(
        db, project, actor, "flag_deleted", flag=flag.key, before={"description": flag.description}
    )
    db.execute(delete(Flag).where(Flag.id == flag.id))


def update_settings(
    db: Session,
    project: Project,
    environment: Environment,
    actor: User,
    flag: Flag,
    data: SettingsUpdate,
) -> FlagSettings:
    # Every change locks the environment before the flag. One fixed order means no deadlocks.
    db.execute(select(Environment.id).where(Environment.id == environment.id).with_for_update())
    current = db.scalar(
        select(FlagSettings)
        .where(FlagSettings.flag_id == flag.id, FlagSettings.environment_id == environment.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if current is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This flag was deleted.")
    if current.version != data.version:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Someone else changed this flag while you were editing. Reload to see their version.",
        )
    before = FlagRules.model_validate(current, extra="ignore").model_dump()
    after = data.model_dump(exclude={"version"})
    if after == before:
        return current
    db.execute(
        update(Environment)
        .where(Environment.id == environment.id)
        .values(revision=Environment.revision + 1)
        .execution_options(synchronize_session=False)
    )
    current.enabled = data.enabled
    current.percentage = data.percentage
    current.rules = after["rules"]
    current.version += 1
    current.updated_at = datetime.now(UTC)
    record(
        db,
        project,
        actor,
        "flag_changed",
        flag=flag.key,
        environment=environment.key,
        before=before,
        after=after,
    )
    return current


def rotate_sdk_key(db: Session, project: Project, environment: Environment, actor: User) -> None:
    environment.sdk_key = new_sdk_key(environment.key)
    record(db, project, actor, "sdk_key_replaced", environment=environment.key)


def sdk_flags(db: Session, environment_id: uuid.UUID) -> SdkFlags | None:
    """Everything an app needs to evaluate flags on its own."""
    # One statement, so the revision always belongs to exactly these flags.
    rows = db.execute(
        select(Environment.revision, Flag.key, FlagSettings)
        .outerjoin(FlagSettings, FlagSettings.environment_id == Environment.id)
        .outerjoin(Flag, Flag.id == FlagSettings.flag_id)
        .where(Environment.id == environment_id)
        .order_by(Flag.key)
        .execution_options(populate_existing=True)
    ).all()
    if not rows:
        return None
    return SdkFlags(
        revision=rows[0].revision,
        flags=[
            SdkFlag(
                key=row.key,
                enabled=row.FlagSettings.enabled,
                percentage=row.FlagSettings.percentage,
                rules=[RuleModel.model_validate(rule) for rule in row.FlagSettings.rules],
            )
            for row in rows
            if row.FlagSettings is not None
        ],
    )


def list_flags(db: Session, project: Project) -> Sequence[Flag]:
    return db.scalars(
        select(Flag)
        .where(Flag.project_id == project.id)
        .options(selectinload(Flag.settings))
        .order_by(Flag.key)
    ).all()


DEMO_FLAGS = (
    (
        "one-page-checkout",
        "Replaces the three-step checkout with a single page.",
        FlagRules(enabled=True, percentage=25, rules=[]),
    ),
    (
        "winter-sale",
        "Shows the sale banner and takes 20% off every price.",
        FlagRules(enabled=False, percentage=100, rules=[]),
    ),
    (
        "express-delivery",
        "Offers next-day delivery. Only the Berlin warehouse can do it for now.",
        FlagRules(
            enabled=True,
            percentage=0,
            rules=[
                RuleModel(
                    conditions=[
                        ConditionModel(attribute="city", operator="is_one_of", values=["Berlin"])
                    ],
                    percentage=100,
                )
            ],
        ),
    ),
)


def create_demo(db: Session) -> User:
    """A throwaway account with sample flags, so visitors can try the dashboard."""
    now = datetime.now(UTC)
    # One demo is created at a time, which keeps the limit below exact.
    db.execute(text("SELECT pg_advisory_xact_lock(7201)"))
    db.execute(delete(User).where(User.expires_at < now))
    demos = db.scalar(select(func.count()).where(User.expires_at.is_not(None))) or 0
    if demos >= settings.max_demos:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "All demo workspaces are in use. Try again in a few hours.",
        )
    user = User(expires_at=now + timedelta(hours=settings.demo_hours))
    db.add(user)
    db.flush()
    project = create_project(db, user, "Corner shop")
    for key, description, rules in DEMO_FLAGS:
        flag = create_flag(db, project, user, FlagCreate(key=key, description=description))
        for environment in project.environments:
            update_settings(
                db,
                project,
                environment,
                user,
                flag,
                SettingsUpdate(**rules.model_dump(), version=1),
            )
    return user
