"""Decides whether a flag is on for a user.

The TypeScript SDK has the same logic in sdk/src/evaluate.ts. Both are tested against
spec/evaluation-cases.json, so a change to one without the other fails the build.
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal, Protocol

import mmh3

AttributeValue = str | int | float | bool
Operator = Literal[
    "is_one_of",
    "is_not_one_of",
    "starts_with",
    "ends_with",
    "contains",
    "greater_than",
    "less_than",
]
Reason = Literal["off", "rule", "rollout"]

BUCKETS = 10_000
NUMBER = re.compile(r"-?[0-9]+(\.[0-9]+)?")


class Condition(Protocol):
    @property
    def attribute(self) -> str: ...
    @property
    def operator(self) -> Operator: ...
    @property
    def values(self) -> Sequence[str]: ...


class Rule(Protocol):
    @property
    def conditions(self) -> Sequence[Condition]: ...
    @property
    def percentage(self) -> int: ...


class FlagConfig(Protocol):
    @property
    def key(self) -> str: ...
    @property
    def enabled(self) -> bool: ...
    @property
    def percentage(self) -> int: ...
    @property
    def rules(self) -> Sequence[Rule]: ...


@dataclass(frozen=True)
class AppUser:
    id: str
    attributes: Mapping[str, AttributeValue] = field(default_factory=dict)


@dataclass(frozen=True)
class Decision:
    on: bool
    reason: Reason
    rule_index: int | None = None


def bucket(flag_key: str, user_id: str) -> int:
    """A number from 0 to 9999 that is always the same for this flag and user.

    The flag key is part of the hash. Without it, the same unlucky users would be first
    in line for every rollout.
    """
    return mmh3.hash(f"{flag_key}:{user_id}", signed=False) % BUCKETS


def in_rollout(flag_key: str, user_id: str, percentage: int) -> bool:
    return bucket(flag_key, user_id) < percentage * BUCKETS // 100


def evaluate(flag: FlagConfig, user: AppUser) -> Decision:
    if not flag.enabled:
        return Decision(on=False, reason="off")
    # The first matching rule decides, even if its own percentage leaves the user out.
    for index, rule in enumerate(flag.rules):
        if all(matches(condition, user) for condition in rule.conditions):
            on = in_rollout(flag.key, user.id, rule.percentage)
            return Decision(on=on, reason="rule", rule_index=index)
    return Decision(on=in_rollout(flag.key, user.id, flag.percentage), reason="rollout")


def matches(condition: Condition, user: AppUser) -> bool:
    actual = user.id if condition.attribute == "id" else user.attributes.get(condition.attribute)
    # An unknown attribute never matches, not even "is not one of". Guessing there could
    # switch a feature on for people it was meant to exclude.
    if actual is None:
        return False
    match condition.operator:
        case "is_one_of":
            return any(equals(actual, value) for value in condition.values)
        case "is_not_one_of":
            return not any(equals(actual, value) for value in condition.values)
        case "starts_with":
            return isinstance(actual, str) and actual.startswith(tuple(condition.values))
        case "ends_with":
            return isinstance(actual, str) and actual.endswith(tuple(condition.values))
        case "contains":
            return isinstance(actual, str) and any(value in actual for value in condition.values)
        case "greater_than" | "less_than":
            number = to_number(actual)
            limit = to_number(condition.values[0])
            if number is None or limit is None:
                return False
            return number > limit if condition.operator == "greater_than" else number < limit


def equals(actual: AttributeValue, value: str) -> bool:
    if isinstance(actual, str):
        return actual == value
    if isinstance(actual, bool):
        return value == ("true" if actual else "false")
    return to_number(value) == float(actual)


def to_number(value: AttributeValue) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, str):
        return float(value) if NUMBER.fullmatch(value) else None
    return float(value)
