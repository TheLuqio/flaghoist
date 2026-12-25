from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest

from tests.conftest import Shop

BERLIN = {
    "conditions": [{"attribute": "city", "operator": "is_one_of", "values": ["Berlin"]}],
    "percentage": 100,
}


def test_a_new_flag_is_off_everywhere(shop: Shop) -> None:
    flag = shop.client.get(f"{shop.url}/flags").json()[0]
    assert {key: value["enabled"] for key, value in flag["environments"].items()} == {
        "development": False,
        "production": False,
    }


def test_environments_are_separate(shop: Shop) -> None:
    assert shop.save(percentage=30, rules=[BERLIN]).status_code == 200
    environments = shop.client.get(f"{shop.url}/flags").json()[0]["environments"]
    assert environments["production"]["enabled"]
    assert environments["production"]["percentage"] == 30
    assert environments["production"]["rules"] == [BERLIN]
    assert not environments["development"]["enabled"]


def test_a_save_based_on_an_old_version_is_refused(shop: Shop) -> None:
    assert shop.save(version=1, percentage=10).json()["version"] == 2
    assert shop.save(version=1, percentage=90).status_code == 409
    flag = shop.client.get(f"{shop.url}/flags").json()[0]
    assert flag["environments"]["production"]["percentage"] == 10


def test_only_one_of_many_simultaneous_saves_wins(shop: Shop) -> None:
    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(lambda n: shop.save(version=1, percentage=n).status_code, range(8)))
    assert sorted(codes) == [200] + [409] * 7
    history = shop.client.get(f"{shop.url}/history").json()["entries"]
    assert sum(entry["action"] == "flag_changed" for entry in history) == 1


def test_the_same_key_created_at_once_makes_one_flag(shop: Shop) -> None:
    def create(_: int) -> int:
        return shop.client.post(f"{shop.url}/flags", json={"key": "same"}).status_code

    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(create, range(8)))
    assert sorted(codes) == [201] + [409] * 7


@pytest.mark.parametrize("key", ["", "Has Capitals", "double--dash", "-dash", "ümlaut", "a" * 61])
def test_bad_flag_keys(shop: Shop, key: str) -> None:
    assert shop.client.post(f"{shop.url}/flags", json={"key": key}).status_code == 422


@pytest.mark.parametrize(
    "changes",
    [
        {"percentage": 101},
        {"percentage": -1},
        {"percentage": 12.5},
        {"rules": [{"conditions": [], "percentage": 100}]},
        {"rules": [{"conditions": [{**BERLIN["conditions"][0], "operator": "like"}]}]},  # type: ignore[index,dict-item]
        {"rules": [{"conditions": [{**BERLIN["conditions"][0], "values": []}]}]},  # type: ignore[index,dict-item]
        {
            "rules": [
                {
                    "conditions": [
                        {"attribute": "age", "operator": "greater_than", "values": ["old"]}
                    ]
                }
            ]
        },
    ],
)
def test_bad_settings(shop: Shop, changes: dict[str, Any]) -> None:
    assert shop.save(**changes).status_code == 422


def test_history_shows_what_changed_and_survives_deletion(shop: Shop) -> None:
    shop.save(percentage=40)
    assert shop.client.delete(f"{shop.url}/flags/new-checkout").status_code == 204
    entries = shop.client.get(f"{shop.url}/history").json()["entries"]
    assert [entry["action"] for entry in entries] == [
        "flag_deleted",
        "flag_changed",
        "flag_created",
        "project_created",
    ]
    changed = entries[1]
    assert changed["actor"] == "owner@shop.example"
    assert changed["environment_key"] == "production"
    assert changed["before"] == {"enabled": False, "percentage": 100, "rules": []}
    assert changed["after"] == {"enabled": True, "percentage": 40, "rules": []}


def test_saving_without_changes_is_not_history(shop: Shop) -> None:
    assert shop.save(percentage=40).json()["version"] == 2
    assert shop.save(version=2, percentage=40).json()["version"] == 2
    assert len(shop.client.get(f"{shop.url}/history").json()["entries"]) == 3


def test_history_comes_in_pages(shop: Shop) -> None:
    for version in range(1, 56):
        assert shop.save(version=version, percentage=version).status_code == 200
    first = shop.client.get(f"{shop.url}/history").json()
    second = shop.client.get(f"{shop.url}/history?before={first['next_before']}").json()
    ids = [entry["id"] for entry in first["entries"] + second["entries"]]
    assert len(first["entries"]) == 50
    assert second["next_before"] is None
    assert len(ids) == len(set(ids)) == 57


def test_deleting_a_project(shop: Shop) -> None:
    assert shop.client.delete(shop.url).status_code == 204
    assert shop.client.get("/api/projects").json() == []
    assert shop.client.get("/sdk/v1/flags", headers=shop.auth()).status_code == 401
