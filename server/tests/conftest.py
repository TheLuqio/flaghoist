import os

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql://flaghoist:flaghoist@localhost:5432/flaghoist_test"
)
os.environ["SECURE_COOKIES"] = "false"
os.environ["HEARTBEAT_SECONDS"] = "0.3"

import socket
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import httpx
import pytest
import uvicorn
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text

from flaghoist.db import engine
from flaghoist.main import app
from flaghoist.security import login_limiter

PASSWORD = "a long enough password"


@pytest.fixture(scope="session", autouse=True)
def tables() -> None:
    """Builds the test database with the real migrations."""
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    command.upgrade(Config(Path(__file__).parent.parent / "alembic.ini"), "head")


@pytest.fixture(autouse=True)
def clean(tables: None) -> None:
    login_limiter.failures.clear()
    with engine.begin() as connection:
        connection.execute(text("TRUNCATE users CASCADE"))


@pytest.fixture
def new_client() -> Iterator[Callable[[], TestClient]]:
    """Makes separate browsers, each with its own cookies."""
    with TestClient(app) as first:
        clients = [first]

        def make() -> TestClient:
            clients.append(TestClient(app))
            return clients[-1]

        yield make


@pytest.fixture
def client(new_client: Callable[[], TestClient]) -> TestClient:
    client = new_client()
    sign_up(client, "owner@shop.example")
    return client


def sign_up(client: TestClient, email: str) -> None:
    response = client.post("/api/auth/register", json={"email": email, "password": PASSWORD})
    assert response.status_code == 201, response.text


class Shop:
    """A project with one flag, and shortcuts for the calls most tests make."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        project = client.post("/api/projects", json={"name": "Shop"}).json()
        self.url = f"/api/projects/{project['id']}"
        self.keys = {item["key"]: item["sdk_key"] for item in project["environments"]}
        response = client.post(f"{self.url}/flags", json={"key": "new-checkout"})
        assert response.status_code == 201, response.text

    def save(
        self, version: int = 1, environment: str = "production", **changes: object
    ) -> httpx.Response:
        body = {"enabled": True, "percentage": 100, "rules": [], "version": version, **changes}
        return self.client.put(
            f"{self.url}/flags/new-checkout/environments/{environment}", json=body
        )

    def auth(self, environment: str = "production") -> dict[str, str]:
        return {"Authorization": f"Bearer {self.keys[environment]}"}


@pytest.fixture
def shop(client: TestClient) -> Shop:
    return Shop(client)


@pytest.fixture
def live_server(clean: None) -> Iterator[str]:
    """A real server on a real port, because the test client can't read endless streams."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = uvicorn.Server(
        uvicorn.Config(app, port=port, log_level="warning", timeout_graceful_shutdown=1)
    )
    thread = threading.Thread(target=server.run)
    thread.start()
    while not server.started:
        time.sleep(0.02)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join()
