from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from flaghoist.config import settings
from flaghoist.db import new_session
from flaghoist.models import LoginSession, User
from tests.conftest import PASSWORD, Shop, sign_up

NewClient = Callable[[], TestClient]


def log_in(client: TestClient, password: str = PASSWORD, email: str = "owner@shop.example") -> int:
    return client.post("/api/auth/login", json={"email": email, "password": password}).status_code


def test_sign_up_log_out_and_log_in(client: TestClient) -> None:
    assert client.get("/api/auth/me").json()["email"] == "owner@shop.example"
    token = client.cookies["flaghoist_session"]
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401

    # The old token is gone on the server too, not just in this browser.
    client.cookies.set("flaghoist_session", token)
    assert client.get("/api/auth/me").status_code == 401

    client.cookies.clear()
    assert log_in(client, email=" Owner@Shop.example ") == 200
    assert client.get("/api/auth/me").status_code == 200


def test_the_cookie_is_hidden_from_scripts_and_other_sites(new_client: NewClient) -> None:
    response = new_client().post(
        "/api/auth/register", json={"email": "a@shop.example", "password": PASSWORD}
    )
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie


def test_wrong_password_and_unknown_email_look_the_same(client: TestClient) -> None:
    wrong = client.post(
        "/api/auth/login", json={"email": "owner@shop.example", "password": "wrong"}
    )
    unknown = client.post("/api/auth/login", json={"email": "x@shop.example", "password": "wrong"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_guessing_a_password_gets_blocked(client: TestClient) -> None:
    assert [log_in(client, "wrong") for _ in range(10)] == [401] * 10
    assert log_in(client) == 429
    assert log_in(client, email="someone-else@shop.example") == 401


@pytest.mark.parametrize(
    "body",
    [
        {"email": "not an email", "password": PASSWORD},
        {"email": "a@shop.example", "password": "short"},
    ],
)
def test_sign_up_checks_its_input(new_client: NewClient, body: dict[str, str]) -> None:
    assert new_client().post("/api/auth/register", json=body).status_code == 422


def test_an_email_can_only_sign_up_once(client: TestClient, new_client: NewClient) -> None:
    body = {"email": "OWNER@shop.example", "password": PASSWORD}
    assert new_client().post("/api/auth/register", json=body).status_code == 409


def test_sign_up_can_be_closed(new_client: NewClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "allow_signup", False)
    body = {"email": "a@shop.example", "password": PASSWORD}
    assert new_client().post("/api/auth/register", json=body).status_code == 403


def test_other_accounts_cannot_see_or_change_a_project(shop: Shop, new_client: NewClient) -> None:
    stranger = new_client()
    calls = [
        ("GET", f"{shop.url}/flags"),
        ("GET", f"{shop.url}/history"),
        ("DELETE", shop.url),
        ("DELETE", f"{shop.url}/flags/new-checkout"),
        ("POST", f"{shop.url}/environments/production/sdk-key"),
    ]
    assert {stranger.request(*call).status_code for call in calls} == {401}
    sign_up(stranger, "stranger@shop.example")
    assert {stranger.request(*call).status_code for call in calls} == {404}
    assert stranger.get("/api/projects").json() == []
    shop.client, owner = stranger, shop.client
    assert shop.save().status_code == 404
    assert len(owner.get(f"{shop.url}/flags").json()) == 1


def test_a_demo_starts_with_sample_flags_and_expires(new_client: NewClient) -> None:
    visitor = new_client()
    created = visitor.post("/api/auth/demo").json()
    assert created["is_demo"]
    assert created["email"] is None
    project = visitor.get("/api/projects").json()[0]
    flags = visitor.get(f"/api/projects/{project['id']}/flags").json()
    assert [flag["key"] for flag in flags] == [
        "express-delivery",
        "one-page-checkout",
        "winter-sale",
    ]

    headers = {"Authorization": f"Bearer {project['environments'][1]['sdk_key']}"}
    assert visitor.get("/sdk/v1/flags", headers=headers).status_code == 200
    with new_session() as db:
        db.execute(update(User).values(expires_at=datetime.now(UTC) - timedelta(minutes=1)))
        db.commit()
    assert visitor.get("/api/auth/me").status_code == 401
    assert visitor.get("/sdk/v1/flags", headers=headers).status_code == 401

    # The next demo clears out the expired one.
    new_client().post("/api/auth/demo")
    with new_session() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert db.scalar(select(func.count()).select_from(LoginSession)) == 1


def test_demos_are_limited(new_client: NewClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "max_demos", 1)
    assert new_client().post("/api/auth/demo").status_code == 201
    assert new_client().post("/api/auth/demo").status_code == 503
