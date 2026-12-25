import uuid
from collections.abc import Sequence
from typing import Annotated

from fastapi import APIRouter, Query, status
from sqlalchemy import delete, select

from flaghoist import service
from flaghoist.api.deps import Broadcast, CurrentUser, OwnEnvironment, OwnFlag, OwnProject
from flaghoist.db import Db
from flaghoist.models import AuditEntry, Flag, FlagSettings, Project
from flaghoist.schemas import (
    AuditOut,
    AuditPage,
    EnvironmentOut,
    FlagCreate,
    FlagOut,
    ProjectCreate,
    ProjectOut,
    SettingsOut,
    SettingsUpdate,
)

router = APIRouter(prefix="/api/projects", tags=["Projects and flags"])

AUDIT_PAGE = 50


def environment_ids(project: Project) -> list[uuid.UUID]:
    return [environment.id for environment in project.environments]


def flag_out(project: Project, flag: Flag) -> FlagOut:
    keys = {environment.id: environment.key for environment in project.environments}
    return FlagOut(
        key=flag.key,
        description=flag.description,
        created_at=flag.created_at,
        environments={
            keys[item.environment_id]: SettingsOut.model_validate(item) for item in flag.settings
        },
    )


@router.get("", response_model=list[ProjectOut])
def list_projects(db: Db, user: CurrentUser) -> Sequence[Project]:
    return db.scalars(
        select(Project).where(Project.owner_id == user.id).order_by(Project.created_at)
    ).all()


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ProjectOut)
def create_project(data: ProjectCreate, db: Db, user: CurrentUser) -> Project:
    project = service.create_project(db, user, data.name)
    db.commit()
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project: OwnProject, db: Db, broadcaster: Broadcast) -> None:
    ids = environment_ids(project)
    # The database deletes everything that belongs to the project (ON DELETE CASCADE).
    db.execute(delete(Project).where(Project.id == project.id))
    db.commit()
    broadcaster.notify(ids)


@router.get("/{project_id}/flags")
def list_flags(project: OwnProject, db: Db) -> list[FlagOut]:
    return [flag_out(project, flag) for flag in service.list_flags(db, project)]


@router.post("/{project_id}/flags", status_code=status.HTTP_201_CREATED)
def create_flag(
    data: FlagCreate, project: OwnProject, db: Db, user: CurrentUser, broadcaster: Broadcast
) -> FlagOut:
    flag = service.create_flag(db, project, user, data)
    db.commit()
    broadcaster.notify(environment_ids(project))
    return flag_out(project, flag)


@router.delete("/{project_id}/flags/{flag_key}", status_code=status.HTTP_204_NO_CONTENT)
def delete_flag(
    project: OwnProject, flag: OwnFlag, db: Db, user: CurrentUser, broadcaster: Broadcast
) -> None:
    service.delete_flag(db, project, user, flag)
    db.commit()
    broadcaster.notify(environment_ids(project))


@router.put(
    "/{project_id}/flags/{flag_key}/environments/{environment}",
    response_model=SettingsOut,
    responses={409: {"description": "Someone else saved a newer version first"}},
)
def update_settings(
    data: SettingsUpdate,
    project: OwnProject,
    environment: OwnEnvironment,
    flag: OwnFlag,
    db: Db,
    user: CurrentUser,
    broadcaster: Broadcast,
) -> FlagSettings:
    saved = service.update_settings(db, project, environment, user, flag, data)
    db.commit()
    broadcaster.notify([environment.id])
    return saved


@router.post("/{project_id}/environments/{environment}/sdk-key", response_model=EnvironmentOut)
def replace_sdk_key(
    project: OwnProject,
    environment: OwnEnvironment,
    db: Db,
    user: CurrentUser,
    broadcaster: Broadcast,
) -> EnvironmentOut:
    """Makes a new SDK key. The old one stops working straight away."""
    service.rotate_sdk_key(db, project, environment, user)
    db.commit()
    broadcaster.notify([environment.id])
    return EnvironmentOut.model_validate(environment)


@router.get("/{project_id}/history")
def history(
    project: OwnProject, db: Db, before: Annotated[int | None, Query()] = None
) -> AuditPage:
    query = select(AuditEntry).where(AuditEntry.project_id == project.id)
    if before is not None:
        query = query.where(AuditEntry.id < before)
    rows = db.scalars(query.order_by(AuditEntry.id.desc()).limit(AUDIT_PAGE + 1)).all()
    page = rows[:AUDIT_PAGE]
    return AuditPage(
        entries=[AuditOut.model_validate(row) for row in page],
        next_before=page[-1].id if len(rows) > AUDIT_PAGE else None,
    )
