import re
import uuid
from datetime import datetime
from typing import Annotated, Any, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from flaghoist.evaluation import NUMBER, Operator, Reason


def check_email(value: str) -> str:
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
        raise ValueError("Enter a valid email address")
    return value


Email = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_lower=True, max_length=254),
    AfterValidator(check_email),
]
Password = Annotated[str, StringConstraints(min_length=10, max_length=200)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
FlagKey = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=60)]
Percentage = Annotated[int, Field(ge=0, le=100, strict=True)]
RuleValue = Annotated[str, StringConstraints(min_length=1, max_length=200)]


class Schema(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")


class Credentials(Schema):
    email: Email
    password: Password


class LoginAttempt(Schema):
    email: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=254)]
    password: Annotated[str, StringConstraints(max_length=200)]


class UserOut(Schema):
    email: str | None
    is_demo: bool
    expires_at: datetime | None


class Options(Schema):
    signup: bool
    demo: bool


class ConditionModel(Schema):
    attribute: Annotated[str, StringConstraints(pattern=r"^[A-Za-z_][A-Za-z0-9_]*$", max_length=40)]
    operator: Operator
    values: Annotated[list[RuleValue], Field(min_length=1, max_length=50)]

    @model_validator(mode="after")
    def comparisons_need_one_number(self) -> Self:
        if self.operator in ("greater_than", "less_than") and (
            len(self.values) != 1 or not NUMBER.fullmatch(self.values[0])
        ):
            raise ValueError("Greater than and less than need exactly one number")
        return self


class RuleModel(Schema):
    conditions: Annotated[list[ConditionModel], Field(min_length=1, max_length=10)]
    percentage: Percentage = 100


class FlagRules(Schema):
    enabled: bool
    percentage: Percentage
    rules: Annotated[list[RuleModel], Field(max_length=20)]


class SettingsUpdate(FlagRules):
    version: int


class SettingsOut(FlagRules):
    version: int
    updated_at: datetime


class FlagCreate(Schema):
    key: FlagKey
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""


class FlagOut(Schema):
    key: str
    description: str
    created_at: datetime
    environments: dict[str, SettingsOut]


class ProjectCreate(Schema):
    name: Name


class EnvironmentOut(Schema):
    key: str
    name: str
    sdk_key: str


class ProjectOut(Schema):
    id: uuid.UUID
    name: str
    environments: list[EnvironmentOut]


class AuditOut(Schema):
    id: int
    actor: str
    action: str
    flag_key: str | None
    environment_key: str | None
    before: dict[str, Any] | None
    after: dict[str, Any] | None
    created_at: datetime


class AuditPage(Schema):
    entries: list[AuditOut]
    next_before: int | None


class SdkFlag(FlagRules):
    key: str


class SdkFlags(Schema):
    revision: int
    flags: list[SdkFlag]


class EvaluateUser(Schema):
    id: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    attributes: Annotated[
        dict[str, Annotated[str, StringConstraints(max_length=500)] | bool | int | float],
        Field(max_length=50),
    ] = {}


class EvaluateRequest(Schema):
    user: EvaluateUser


class DecisionOut(Schema):
    on: bool
    reason: Reason
    rule_index: int | None
