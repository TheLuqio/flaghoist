"""What apps call. These routes use an SDK key instead of a login."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Response, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from flaghoist import evaluation, service
from flaghoist.api.deps import Broadcast, SdkEnvironment, get_sdk_environment
from flaghoist.broadcast import Broadcaster, TooManyStreams
from flaghoist.config import settings
from flaghoist.db import new_session
from flaghoist.schemas import DecisionOut, EvaluateRequest, SdkFlags

router = APIRouter(prefix="/sdk/v1", tags=["For apps"])


def load_flags(environment_id: uuid.UUID) -> SdkFlags:
    with new_session() as db:
        flags = service.sdk_flags(db, environment_id)
    if flags is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Unknown SDK key.")
    return flags


@router.get("/flags", response_model=SdkFlags)
def get_flags(
    environment_id: SdkEnvironment,
    response: Response,
    if_none_match: Annotated[str | None, Header()] = None,
) -> SdkFlags | Response:
    flags = load_flags(environment_id)
    # Weak, because a proxy may compress the body on the way.
    etag = f'W/"{flags.revision}"'
    if if_none_match == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "no-cache"
    return flags


@router.get("/stream", response_class=StreamingResponse)
async def stream_flags(
    environment_id: SdkEnvironment,
    broadcaster: Broadcast,
    authorization: Annotated[str, Header()] = "",
) -> StreamingResponse:
    """Server-sent events: all flags now, then all flags again after every change."""
    if broadcaster.open_streams >= broadcaster.max_streams:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Too many open streams.")
    return StreamingResponse(
        flag_events(environment_id, authorization, broadcaster),
        media_type="text/event-stream",
        # Tells nginx-style proxies to pass events on instead of collecting them.
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


async def flag_events(
    environment_id: uuid.UUID, authorization: str, broadcaster: Broadcaster
) -> AsyncIterator[str]:
    try:
        # Listening starts before the first read. The other way round, a change in
        # between would be missed.
        with broadcaster.listen(environment_id) as changed:
            changed.set()
            while True:
                try:
                    await asyncio.wait_for(changed.wait(), settings.heartbeat_seconds)
                except TimeoutError:
                    # Keeps proxies from closing a quiet connection, and lets the SDK
                    # notice when the server is gone.
                    yield ": still here\n\n"
                    continue
                changed.clear()
                # Checked again on every change, so replacing a key also ends its streams.
                await run_in_threadpool(get_sdk_environment, authorization)
                flags = await run_in_threadpool(load_flags, environment_id)
                yield f"event: flags\ndata: {flags.model_dump_json()}\n\n"
    except (HTTPException, TooManyStreams):
        return


@router.post("/evaluate")
def evaluate(data: EvaluateRequest, environment_id: SdkEnvironment) -> dict[str, DecisionOut]:
    """Decisions for one user, for apps in languages without an SDK."""
    user = evaluation.AppUser(data.user.id, data.user.attributes)
    return {
        flag.key: DecisionOut.model_validate(evaluation.evaluate(flag, user))
        for flag in load_flags(environment_id).flags
    }
