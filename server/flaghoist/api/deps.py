import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Cookie, Depends, Header, HTTPException, Request, status
from sqlalchemy import select

from flaghoist.broadcast import Broadcaster
from flaghoist.db import Db, new_session
from flaghoist.models import Environment, Flag, LoginSession, Project, User
from flaghoist.security import hash_token

SESSION_COOKIE = "flaghoist_session"


def get_broadcaster(request: Request) -> Broadcaster:
    broadcaster: Broadcaster = request.app.state.broadcaster
    return broadcaster


def get_user(
    db: Db,
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE, include_in_schema=False)] = None,
) -> User:
    now = datetime.now(UTC)
    user = token and db.scalar(
        select(User)
        .join(LoginSession, LoginSession.user_id == User.id)
        .where(LoginSession.token_hash == hash_token(token), LoginSession.expires_at > now)
    )
    if not user or (user.expires_at and user.expires_at < now):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Log in to continue.")
    return user


CurrentUser = Annotated[User, Depends(get_user)]


def get_project(project_id: uuid.UUID, db: Db, user: CurrentUser) -> Project:
    project = db.get(Project, project_id)
    # The same answer for "not yours" and "does not exist", so ids can't be probed.
    if project is None or project.owner_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found.")
    return project


OwnProject = Annotated[Project, Depends(get_project)]


def get_environment(environment: str, project: OwnProject) -> Environment:
    for candidate in project.environments:
        if candidate.key == environment:
            return candidate
    raise HTTPException(status.HTTP_404_NOT_FOUND, "Environment not found.")


def get_flag(flag_key: str, db: Db, project: OwnProject) -> Flag:
    flag = db.scalar(select(Flag).where(Flag.project_id == project.id, Flag.key == flag_key))
    if flag is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flag not found.")
    return flag


def get_sdk_environment(authorization: Annotated[str, Header()] = "") -> uuid.UUID:
    """Finds the environment for an SDK key.

    Opens its own short database session, because a stream can stay open for hours and
    must not hold a connection for that long.
    """
    key = authorization.removeprefix("Bearer ").strip()
    with new_session() as db:
        row = db.execute(
            select(Environment.id, User.expires_at)
            .join(Project, Project.id == Environment.project_id)
            .join(User, User.id == Project.owner_id)
            .where(Environment.sdk_key == key)
        ).one_or_none()
    if row is None or (row.expires_at and row.expires_at < datetime.now(UTC)):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Unknown SDK key.")
    environment_id: uuid.UUID = row.id
    return environment_id


Broadcast = Annotated[Broadcaster, Depends(get_broadcaster)]
OwnEnvironment = Annotated[Environment, Depends(get_environment)]
OwnFlag = Annotated[Flag, Depends(get_flag)]
SdkEnvironment = Annotated[uuid.UUID, Depends(get_sdk_environment)]
