import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    type_annotation_map = {datetime: DateTime(timezone=True)}  # noqa: RUF012


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # Demo visitors have no email or password, only a session.
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(200))
    expires_at: Mapped[datetime | None] = mapped_column(index=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    @property
    def is_demo(self) -> bool:
        return self.email is None

    @property
    def label(self) -> str:
        return self.email or "Demo visitor"


class LoginSession(Base):
    __tablename__ = "login_sessions"

    # Only the hash is stored, so a leaked table can't be used to log in.
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    expires_at: Mapped[datetime]


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    environments: Mapped[list["Environment"]] = relationship(
        order_by="Environment.position", passive_deletes=True
    )


class Environment(Base):
    __tablename__ = "environments"
    __table_args__ = (UniqueConstraint("project_id", "key"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(30))
    name: Mapped[str] = mapped_column(String(30))
    position: Mapped[int]
    # Read-only and shipped inside browser apps, so it is an identifier rather than a secret.
    sdk_key: Mapped[str] = mapped_column(String(60), unique=True)
    # Goes up with every change that apps can see. Used as the ETag.
    revision: Mapped[int] = mapped_column(default=1)


class Flag(Base):
    __tablename__ = "flags"
    __table_args__ = (UniqueConstraint("project_id", "key"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    settings: Mapped[list["FlagSettings"]] = relationship(passive_deletes=True)


class FlagSettings(Base):
    """How one flag behaves in one environment."""

    __tablename__ = "flag_settings"
    __table_args__ = (CheckConstraint("percentage BETWEEN 0 AND 100", name="percentage_range"),)

    flag_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("flags.id", ondelete="CASCADE"), primary_key=True
    )
    environment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("environments.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    enabled: Mapped[bool] = mapped_column(default=False)
    percentage: Mapped[int] = mapped_column(default=100)
    rules: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
    # Goes up with every save. A save based on an older version is refused.
    version: Mapped[int] = mapped_column(default=1)
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())


class AuditEntry(Base):
    """Who changed what. Rows are only ever added."""

    __tablename__ = "audit_entries"
    __table_args__ = (Index("audit_by_project", "project_id", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    actor: Mapped[str] = mapped_column(String(254))
    action: Mapped[str] = mapped_column(String(30))
    # Plain text instead of foreign keys, so history survives when a flag is deleted.
    flag_key: Mapped[str | None] = mapped_column(String(60))
    environment_key: Mapped[str | None] = mapped_column(String(30))
    before: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    after: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
