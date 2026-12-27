# Flaghoist

[![CI](https://github.com/TheLuqio/flaghoist/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/TheLuqio/flaghoist/actions/workflows/ci.yml)

**[Try the live demo](https://flaghoist-production.up.railway.app)**, no account needed.

A feature flag service. It switches parts of an app on and off while the app is running:
start with 5% of your users, watch what happens, then go to everyone or back to nobody.

![The dashboard with three flags, next to the sample shop they control](docs/dashboard-and-shop.png)

- **Gradual rollouts:** a feature goes to a share of users, and each user keeps the same answer
- **Targeting rules:** for example, only users in Berlin, or only customers with more than 10 orders
- **Live updates:** a change reached 100 connected apps in about 0.3 seconds on a two-core machine
- **Keeps working offline:** apps decide from memory, so they survive when Flaghoist is down
- **History:** every change is recorded with who, what and when

**Stack:** Python, FastAPI, SQLAlchemy, PostgreSQL, TypeScript, React, Docker, GitHub Actions

## Run it

You only need Docker.

```bash
git clone https://github.com/TheLuqio/flaghoist.git
cd flaghoist
docker compose up --build
```

Open http://localhost:8000 and click **Try the live demo**. Then click **Open the sample shop**,
put the two windows side by side and switch some flags. The API docs are at
http://localhost:8000/docs.

## Use it in an app

```ts
import { FlagClient } from '@flaghoist/sdk';

const flags = new FlagClient({ url: 'http://localhost:8000', sdkKey: 'fh_prod_...' });
await flags.ready();

const user = { id: 'user-1', attributes: { city: 'Berlin' } };
if (flags.isOn('new-checkout', user)) {
  // show the new checkout
}
```

Apps in other languages can call `POST /sdk/v1/evaluate`. The SDK is part of this repository and
not published on npm.

## How it works

```mermaid
flowchart LR
  dashboard[Dashboard<br>React] -- save a flag --> server[Server<br>FastAPI]
  server -- save --> db[(PostgreSQL)]
  server -- all flags, after every change --> sdk[SDK inside your app]
  sdk -- isOn, answered from memory --> app[Your app]
```

| Folder   | What is in it                                              |
| -------- | ---------------------------------------------------------- |
| `server` | The API, the database and the live updates                 |
| `sdk`    | The TypeScript library that apps use, without dependencies |
| `web`    | The dashboard and the sample shop                          |
| `spec`   | Test cases that the server and the SDK both have to pass   |

## Design decisions

**Rollouts use a hash, not a list of users.** `murmur3("flag key:user id")` gives every user a
number from 0 to 9999. At 25%, everyone below 2500 gets the feature. Nothing has to be stored per
user, the answer never changes between visits, and going from 25% to 50% only adds people. The flag
key is part of the hash, so different flags pick different users.

**Two languages, one set of test cases.** The server (Python) and the SDK (TypeScript) both decide
who gets a flag. If they disagreed, the same user would see two versions of an app. Both run the
cases in `spec/evaluation-cases.json`, including the hash of names like "Yiğit" and "🚩".

**The SDK decides on its own.** It keeps all flags in memory, so a check takes no network request and
never throws. If the connection drops, it keeps the last known flags and reconnects with growing,
random pauses. If a network blocks streams, it falls back to normal requests.

**The stream sends the full list every time.** Sending only the difference would be smaller, but one
lost message would leave an app wrong until the next restart. The server also starts listening for
changes before it reads the flags, because a change in between would otherwise be missed.

**Two people can't overwrite each other.** Every save includes the version it is based on. If someone
else saved first, the server answers `409 Conflict`, and the dashboard keeps your edits and offers to
load theirs.

**Server-sent events instead of WebSockets.** Updates only go in one direction, and this is plain
HTTP. The SDK reads the stream with `fetch`, because the browser's `EventSource` can't send a key in
a header.

## Limits

- Live updates are passed on in memory, so the server has to run as a single process. More than one
  would need a shared channel such as Postgres `LISTEN/NOTIFY`.
- Flags are on or off. There are no flags with several values.
- A project belongs to one account. There are no teams or roles.
- An SDK key in a browser app can be read by visitors, and so can the rules. Rules should not contain
  personal data.

## Development

You need Python 3.12 or newer, Node.js 22 or newer and Docker for the database.

```bash
docker compose up --detach db
pip install -e './server[dev]'
npm install
npm run build

cd server
alembic upgrade head
SECURE_COOKIES=false uvicorn flaghoist.main:app --reload   # API on port 8000
```

In a second terminal, `npm run dev -w web` starts the dashboard on http://localhost:5173. In
Windows PowerShell, set the variable first with `$env:SECURE_COOKIES = 'false'`.

| Tests                                     | Command                                          |
| ----------------------------------------- | ------------------------------------------------ |
| Server, with a real PostgreSQL            | `cd server && pytest`                            |
| SDK and dashboard                         | `npm test`                                       |
| Whole system in a browser                 | `npm run build && npm run e2e -w web`            |
| Speed of live updates, with a running app | `cd server && python scripts/measure_streams.py` |

The server tests use a database called `flaghoist_test`. Create it once with
`docker compose exec db createdb -U flaghoist flaghoist_test`.

## Deploy it for free

The live demo runs on [Railway](https://railway.com), with its database on
[Neon](https://neon.com). Neither needs a credit card.

1. Create a free PostgreSQL database on Neon and copy its connection string.
2. On Railway, create a project from this repository. It finds the `Dockerfile` by itself.
3. Add these variables, then deploy:

   | Variable       | Value                                                                  |
   | -------------- | ---------------------------------------------------------------------- |
   | `DATABASE_URL` | The connection string from Neon                                        |
   | `ALLOW_SIGNUP` | `false`, so visitors use the demo. Set it to `true` to make an account |
   | `PORT`         | `8000`                                                                 |

4. Under **Settings > Networking**, generate a domain with the target port `8000`.

The repository also has a `render.yaml` for [Render](https://render.com), which may ask for a card.
