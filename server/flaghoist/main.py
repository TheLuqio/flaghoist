import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from flaghoist.api import auth, projects, sdk
from flaghoist.broadcast import Broadcaster
from flaghoist.config import settings


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.broadcaster.loop = asyncio.get_running_loop()
    yield


app = FastAPI(
    title="Flaghoist",
    version="0.1.0",
    description="Switch features on and off without releasing the app again.",
    lifespan=lifespan,
)
app.state.broadcaster = Broadcaster(settings.max_streams)

# Any website may call the SDK routes. The dashboard routes rely on a SameSite cookie that
# other sites can't use, and no credentials are allowed here.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type", "If-None-Match"],
    expose_headers=["ETag"],
)


@app.middleware("http")
async def security_headers(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "same-origin"
    return response


app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(sdk.router)


@app.get("/health", tags=["Operations"])
def health() -> dict[str, str]:
    """Leaves the database alone. Hosts call this every few seconds, which would keep a free
    database awake and use up its hours."""
    return {"status": "ok"}


if settings.static_dir is not None:
    static = settings.static_dir
    app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def dashboard(path: str) -> FileResponse:
        """Every other address belongs to the dashboard, which has its own router."""
        if path.startswith(("api/", "sdk/")):
            raise HTTPException(404, "Not found.")
        if path == "favicon.svg":
            return FileResponse(static / "favicon.svg")
        return FileResponse(static / "index.html", headers={"Cache-Control": "no-cache"})
