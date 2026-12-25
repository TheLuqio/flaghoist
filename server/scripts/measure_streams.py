"""Measures how long a flag change takes to reach many connected apps.

Start the server first, then run: python scripts/measure_streams.py --apps 100
"""

import argparse
import asyncio
import json
import statistics
import time

import httpx

CHANGES = 20


async def follow(
    client: httpx.AsyncClient, key: str, arrivals: dict[int, list[float]], ready: asyncio.Semaphore
) -> None:
    headers = {"Authorization": f"Bearer {key}"}
    async with client.stream("GET", "/sdk/v1/stream", headers=headers) as response:
        response.raise_for_status()
        async for line in response.aiter_lines():
            if not line.startswith("data: "):
                continue
            now = time.perf_counter()
            flags = {flag["key"]: flag for flag in json.loads(line[6:])["flags"]}
            percentage = flags["winter-sale"]["percentage"]
            if percentage == 100:
                ready.release()
            else:
                arrivals[percentage].append(now)


async def main(url: str, apps: int) -> None:
    limits = httpx.Limits(max_connections=None)
    async with httpx.AsyncClient(base_url=url, timeout=30, limits=limits) as client:
        (await client.post("/api/auth/demo")).raise_for_status()
        project = (await client.get("/api/projects")).json()[0]
        key = next(e["sdk_key"] for e in project["environments"] if e["key"] == "production")
        path = f"/api/projects/{project['id']}/flags/winter-sale/environments/production"

        arrivals: dict[int, list[float]] = {number: [] for number in range(CHANGES)}
        ready = asyncio.Semaphore(0)
        followers = [asyncio.create_task(follow(client, key, arrivals, ready)) for _ in range(apps)]
        for _ in range(apps):
            await ready.acquire()

        delays: list[float] = []
        for number in range(CHANGES):
            body = {"enabled": True, "percentage": number, "rules": [], "version": number + 1}
            started = time.perf_counter()
            (await client.put(path, json=body)).raise_for_status()
            while len(arrivals[number]) < apps:
                await asyncio.sleep(0.005)
            delays += [(arrival - started) * 1000 for arrival in arrivals[number]]
        for follower in followers:
            follower.cancel()

    delays.sort()
    print(f"{apps} apps, {CHANGES} changes, measured from sending the change to receiving it")
    print(f"median {statistics.median(delays):.0f} ms")
    print(f"95%    {delays[int(len(delays) * 0.95)]:.0f} ms")
    print(f"worst  {delays[-1]:.0f} ms")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://localhost:8000")
    parser.add_argument("--apps", type=int, default=100)
    arguments = parser.parse_args()
    asyncio.run(main(arguments.url, arguments.apps))
