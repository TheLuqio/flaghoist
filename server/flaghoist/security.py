import hashlib
import secrets
import time
from collections import defaultdict, deque
from threading import Lock

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

hasher = PasswordHasher()
# Checked when the email is unknown, so a wrong email takes as long as a wrong password.
DUMMY_HASH = hasher.hash("no account has this password")


def hash_password(password: str) -> str:
    return hasher.hash(password)


def password_matches(password_hash: str | None, password: str) -> bool:
    try:
        hasher.verify(password_hash or DUMMY_HASH, password)
    except (VerificationError, InvalidHashError):
        return False
    return password_hash is not None


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    # A fast hash is fine here: the token is random, so there is nothing to guess.
    return hashlib.sha256(token.encode()).hexdigest()


def new_sdk_key(environment: str) -> str:
    return f"fh_{environment[:4]}_{secrets.token_urlsafe(24)}"


class FailureLimiter:
    """Stops password guessing: too many failures for one email block it for a while."""

    def __init__(self, limit: int = 10, window_seconds: float = 900) -> None:
        self.limit = limit
        self.window = window_seconds
        self.failures: defaultdict[str, deque[float]] = defaultdict(deque)
        self.lock = Lock()

    def blocked(self, key: str) -> bool:
        with self.lock:
            self._forget_old()
            return len(self.failures.get(key, ())) >= self.limit

    def record(self, key: str) -> None:
        with self.lock:
            self.failures[key].append(time.monotonic())

    def clear(self, key: str) -> None:
        with self.lock:
            self.failures.pop(key, None)

    def _forget_old(self) -> None:
        cutoff = time.monotonic() - self.window
        for key in list(self.failures):
            times = self.failures[key]
            while times and times[0] < cutoff:
                times.popleft()
            if not times:
                del self.failures[key]


login_limiter = FailureLimiter()
