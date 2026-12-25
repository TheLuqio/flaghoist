import json
import threading
import time
from collections.abc import Iterator
from typing import Any

import httpx
import pytest

from flaghoist.main import app
from tests.conftest import Shop


def test_flags_need_a_valid_key(shop: Shop) -> None:
    assert shop.client.get("/sdk/v1/flags").status_code == 401
    headers = {"Authorization": "Bearer fh_prod_wrong"}
    assert shop.client.get("/sdk/v1/flags", headers=headers).status_code == 401


def test_each_key_only_sees_its_own_environment(shop: Shop) -> None:
    shop.save(environment="production")
    production = shop.client.get("/sdk/v1/flags", headers=shop.auth("production")).json()
    development = shop.client.get("/sdk/v1/flags", headers=shop.auth("development")).json()
    assert production["flags"] == [
        {"key": "new-checkout", "enabled": True, "percentage": 100, "rules": []}
    ]
    assert not development["flags"][0]["enabled"]


def test_an_unchanged_answer_is_not_sent_again(shop: Shop) -> None:
    first = shop.client.get("/sdk/v1/flags", headers=shop.auth())
    headers = {**shop.auth(), "If-None-Match": first.headers["etag"]}
    assert shop.client.get("/sdk/v1/flags", headers=headers).status_code == 304
    shop.save()
    assert shop.client.get("/sdk/v1/flags", headers=headers).status_code == 200


def test_an_empty_project_has_no_flags(shop: Shop) -> None:
    shop.client.delete(f"{shop.url}/flags/new-checkout")
    assert shop.client.get("/sdk/v1/flags", headers=shop.auth()).json()["flags"] == []


def test_evaluate_on_the_server(shop: Shop) -> None:
    rule = {"conditions": [{"attribute": "age", "operator": "greater_than", "values": ["17"]}]}
    shop.save(percentage=0, rules=[rule])

    def decide(age: int) -> Any:
        body = {"user": {"id": "user-1", "attributes": {"age": age}}}
        response = shop.client.post("/sdk/v1/evaluate", json=body, headers=shop.auth())
        return response.json()["new-checkout"]

    assert decide(18) == {"on": True, "reason": "rule", "rule_index": 0}
    assert decide(17) == {"on": False, "reason": "rollout", "rule_index": None}


def test_a_replaced_key_stops_working(shop: Shop) -> None:
    url = f"{shop.url}/environments/production/sdk-key"
    new_key = shop.client.post(url).json()["sdk_key"]
    assert shop.client.get("/sdk/v1/flags", headers=shop.auth()).status_code == 401
    headers = {"Authorization": f"Bearer {new_key}"}
    assert shop.client.get("/sdk/v1/flags", headers=headers).status_code == 200


def test_other_websites_may_call_the_sdk_routes_but_not_with_cookies(shop: Shop) -> None:
    headers = {**shop.auth(), "Origin": "https://shop.example"}
    response = shop.client.get("/sdk/v1/flags", headers=headers)
    assert response.headers["access-control-allow-origin"] == "*"
    assert "access-control-allow-credentials" not in response.headers


@pytest.fixture
def live_shop(live_server: str) -> Iterator[Shop]:
    with httpx.Client(base_url=live_server, timeout=5) as client:
        client.post(
            "/api/auth/register",
            json={"email": "live@shop.example", "password": "a long enough password"},
        )
        yield Shop(client)  # type: ignore[arg-type]


def flag_events(lines: Iterator[str]) -> Iterator[dict[str, Any]]:
    for line in lines:
        if line.startswith("data: "):
            yield json.loads(line.removeprefix("data: "))


def test_the_stream_sends_flags_now_and_after_every_change(live_shop: Shop) -> None:
    with live_shop.client.stream("GET", "/sdk/v1/stream", headers=live_shop.auth()) as response:
        events = flag_events(response.iter_lines())
        assert next(events)["flags"][0]["enabled"] is False
        live_shop.save()
        assert next(events)["flags"][0]["enabled"] is True
        # A change in another environment is not sent, so the next event is the deletion.
        live_shop.save(environment="development")
        live_shop.client.delete(f"{live_shop.url}/flags/new-checkout")
        assert next(events)["flags"] == []


def test_a_quiet_stream_sends_heartbeats(live_shop: Shop) -> None:
    with live_shop.client.stream("GET", "/sdk/v1/stream", headers=live_shop.auth()) as response:
        assert ": still here" in response.iter_lines()


def test_every_stream_ends_on_the_newest_version(live_shop: Shop) -> None:
    """Many apps connect while the flag is being changed. None may stay on an old version."""
    changes = 30
    seen: list[int] = []

    def follow() -> None:
        with (
            httpx.Client(base_url=live_shop.client.base_url, timeout=10) as client,
            client.stream("GET", "/sdk/v1/stream", headers=live_shop.auth()) as response,
        ):
            revisions = []
            for event in flag_events(response.iter_lines()):
                revisions.append(event["revision"])
                if event["flags"][0]["percentage"] == changes:
                    break
            assert revisions == sorted(revisions)
            seen.append(revisions[-1])

    threads = [threading.Thread(target=follow) for _ in range(20)]
    for version in range(1, changes + 1):
        if version <= len(threads):
            threads[version - 1].start()
        assert live_shop.save(version=version, percentage=version).status_code == 200
    for thread in threads:
        thread.join(timeout=10)
    assert len(seen) == len(threads)
    assert len(set(seen)) == 1


def test_replacing_the_key_closes_its_streams(live_shop: Shop) -> None:
    with live_shop.client.stream("GET", "/sdk/v1/stream", headers=live_shop.auth()) as response:
        lines = response.iter_lines()
        next(flag_events(lines))
        live_shop.client.post(f"{live_shop.url}/environments/production/sdk-key")
        assert not list(flag_events(lines))


def test_streams_are_limited_and_freed_again(
    live_shop: Shop, monkeypatch: pytest.MonkeyPatch
) -> None:
    broadcaster = app.state.broadcaster
    monkeypatch.setattr(broadcaster, "max_streams", 1)
    with live_shop.client.stream("GET", "/sdk/v1/stream", headers=live_shop.auth()) as response:
        # Kept in a variable, because httpx closes the stream once its iterator is gone.
        events = flag_events(response.iter_lines())
        next(events)
        second = live_shop.client.get("/sdk/v1/stream", headers=live_shop.auth())
        assert second.status_code == 503
    deadline = time.monotonic() + 5
    while broadcaster.open_streams and time.monotonic() < deadline:
        time.sleep(0.05)
    assert broadcaster.open_streams == 0
    assert not broadcaster.listeners
