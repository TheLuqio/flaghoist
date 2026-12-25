import json
from pathlib import Path
from typing import Any

import pytest

from flaghoist.evaluation import AppUser, bucket, evaluate, in_rollout
from flaghoist.schemas import SdkFlag

SPEC = json.loads(
    (Path(__file__).parents[2] / "spec" / "evaluation-cases.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", SPEC["cases"], ids=lambda case: case["name"])
def test_shared_cases(case: dict[str, Any]) -> None:
    user = AppUser(case["user"]["id"], case["user"]["attributes"])
    decision = evaluate(SdkFlag.model_validate(case["flag"]), user)
    assert decision.__dict__ == case["expected"]


@pytest.mark.parametrize("case", SPEC["buckets"], ids=lambda case: case["user_id"] or "empty")
def test_shared_buckets(case: dict[str, Any]) -> None:
    assert bucket(case["flag_key"], case["user_id"]) == case["bucket"]


def test_rollout_is_close_to_the_percentage() -> None:
    users = [f"user-{number}" for number in range(20_000)]
    for percentage in (1, 10, 50, 90):
        share = sum(in_rollout("new-checkout", user, percentage) for user in users) / len(users)
        assert share == pytest.approx(percentage / 100, abs=0.01)


def test_raising_the_percentage_never_removes_anyone() -> None:
    users = [f"user-{number}" for number in range(500)]
    before: set[str] = set()
    for percentage in range(0, 101, 5):
        now = {user for user in users if in_rollout("new-checkout", user, percentage)}
        assert before <= now
        before = now
    assert before == set(users)


def test_flags_pick_different_users() -> None:
    users = [f"user-{number}" for number in range(10_000)]
    both = sum(in_rollout("a", user, 50) and in_rollout("b", user, 50) for user in users)
    # Independent halves overlap in a quarter. The same half twice would be 50%.
    assert both / len(users) == pytest.approx(0.25, abs=0.02)
