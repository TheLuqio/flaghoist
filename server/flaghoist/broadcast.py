import asyncio
import uuid
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager


class TooManyStreams(Exception):
    pass


class Broadcaster:
    """Wakes up open streams when an environment changes.

    It only says "something changed". Each stream then reads the newest flags from the
    database, so a burst of changes becomes one read and nobody ends up on an old version.

    It lives in memory, which means one server process. Running several would need a shared
    channel such as Postgres LISTEN/NOTIFY.
    """

    def __init__(self, max_streams: int) -> None:
        self.max_streams = max_streams
        self.open_streams = 0
        self.listeners: defaultdict[uuid.UUID, set[asyncio.Event]] = defaultdict(set)
        self.loop: asyncio.AbstractEventLoop | None = None

    @contextmanager
    def listen(self, environment_id: uuid.UUID) -> Iterator[asyncio.Event]:
        if self.open_streams >= self.max_streams:
            raise TooManyStreams
        event = asyncio.Event()
        self.open_streams += 1
        self.listeners[environment_id].add(event)
        try:
            yield event
        finally:
            self.open_streams -= 1
            self.listeners[environment_id].discard(event)
            if not self.listeners[environment_id]:
                del self.listeners[environment_id]

    def notify(self, environment_ids: list[uuid.UUID]) -> None:
        """Call this after the commit. Safe to call from request threads."""
        if self.loop is not None and not self.loop.is_closed():
            self.loop.call_soon_threadsafe(self._wake, environment_ids)

    def _wake(self, environment_ids: list[uuid.UUID]) -> None:
        for environment_id in environment_ids:
            for event in self.listeners.get(environment_id, ()):
                event.set()
