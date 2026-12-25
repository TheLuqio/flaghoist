from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Cookie, HTTPException, Response, status
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from flaghoist import service
from flaghoist.api.deps import SESSION_COOKIE, CurrentUser
from flaghoist.config import settings
from flaghoist.db import Db
from flaghoist.models import LoginSession, User
from flaghoist.schemas import Credentials, LoginAttempt, Options, UserOut
from flaghoist.security import (
    hash_password,
    hash_token,
    login_limiter,
    new_token,
    password_matches,
)

router = APIRouter(prefix="/api/auth", tags=["Accounts"])


def start_session(db: Session, response: Response, user: User) -> None:
    now = datetime.now(UTC)
    db.execute(delete(LoginSession).where(LoginSession.expires_at < now))
    expires_at = user.expires_at or now + timedelta(days=settings.session_days)
    token = new_token()
    db.add(LoginSession(token_hash=hash_token(token), user_id=user.id, expires_at=expires_at))
    db.commit()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        expires=expires_at,
        httponly=True,
        secure=settings.secure_cookies,
        samesite="lax",
    )


@router.get("/options")
def options() -> Options:
    return Options(signup=settings.allow_signup, demo=settings.allow_demo)


@router.post("/register", status_code=status.HTTP_201_CREATED, response_model=UserOut)
def register(data: Credentials, db: Db, response: Response) -> User:
    if not settings.allow_signup:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Sign-up is closed on this server.")
    user_id = db.scalar(
        insert(User)
        .values(email=data.email, password_hash=hash_password(data.password))
        .on_conflict_do_nothing(index_elements=["email"])
        .returning(User.id)
    )
    if user_id is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This email already has an account.")
    user = db.get_one(User, user_id)
    start_session(db, response, user)
    return user


@router.post("/login", response_model=UserOut)
def login(data: LoginAttempt, db: Db, response: Response) -> User:
    if login_limiter.blocked(data.email):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed attempts. Wait 15 minutes."
        )
    user = db.scalar(select(User).where(User.email == data.email))
    if not password_matches(user.password_hash if user else None, data.password) or user is None:
        login_limiter.record(data.email)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password.")
    login_limiter.clear(data.email)
    start_session(db, response, user)
    return user


@router.post("/demo", status_code=status.HTTP_201_CREATED, response_model=UserOut)
def demo(db: Db, response: Response) -> User:
    if not settings.allow_demo:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The demo is switched off on this server.")
    user = service.create_demo(db)
    start_session(db, response, user)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    db: Db,
    response: Response,
    token: Annotated[str | None, Cookie(alias=SESSION_COOKIE, include_in_schema=False)] = None,
) -> None:
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == hash_token(token)))
        db.commit()
    response.delete_cookie(SESSION_COOKIE)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser) -> User:
    return user
