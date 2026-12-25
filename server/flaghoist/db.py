from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from flaghoist.config import settings

# pool_pre_ping replaces connections that the database closed while it was asleep.
engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=5,
    # Prepared statements break behind connection poolers such as PgBouncer.
    connect_args={"prepare_threshold": None},
)
new_session = sessionmaker(engine, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    with new_session() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]
