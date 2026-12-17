# Board Game Night Planner

A containerized REST API for organizing board game nights. Keep a catalog of the games you own and schedule play sessions (who hosts, where, when, and which game).

Built with **Node.js (Express)** and **PostgreSQL** on the backend, a small
**vanilla HTML/CSS/JS** frontend, orchestrated with **Docker Compose**.

## Features

- Full CRUD for **games** and **sessions** (list, get by ID, create, update, delete)
- One-to-many relation: a game can have many sessions (`sessions.game_id` is a foreign key)
- Input validation with clear error messages and correct HTTP status codes
- Filters: search games by name or player count, filter sessions by status, game or host
- Health endpoint that also checks the database connection
- Persistent data in a Docker named volume
- Postman collection with automated tests for every endpoint
- Dark-themed web UI (`frontend/`) to manage the game shelf and the session calendar without Postman

## Architecture

```
       host machine                              Docker network "bgn-network"
  ┌──────────────────┐         ┌──────────────────────┐  SQL  ┌──────────────────────┐
  │ Browser           │  HTTP  │ frontend (nginx)      │       │ db (PostgreSQL 16)   │
  │ localhost:8080    ├───────►│ static files + /api/* │       │ host name: "db"      │
  └──────────────────┘         │ proxied to backend    │       │ port 5432 (internal) │
                                └──────────┬────────────┘       └──────────┬───────────┘
                                           │ HTTP                          │
                                           ▼                               │
                                ┌──────────────────────┐                  │
                                │ backend (Node/Express)├──────────────────┘
                                │ container port 3000   │
                                └──────────┬─────────────┘
                                           │
  ┌──────────────────┐                    │
  │ Postman / curl    │  HTTP              │
  │ localhost:3000     ├───────────────────┘
  └──────────────────┘
```

- The backend reaches the database by its **service name** (`DB_HOST=db`), resolved by Docker's built-in DNS.
- Only the backend port is published to the host. The database is **not** exposed outside the network.
- `depends_on` with a **healthcheck** makes the backend wait until PostgreSQL is ready.
- The backend also retries the connection and creates the tables on startup (`schema.sql` is idempotent).

## Requirements

- [Docker](https://docs.docker.com/get-docker/) with Docker Compose v2 (nothing else needs to be installed)

## Quick start

```bash
git clone <your-repository-url>
cd board-game-night-planner

# The supplied project ZIP includes a configured .env file.
# If you are using a source-only checkout, create one from the template:
# cp .env.example .env      # (Windows: copy .env.example .env)

# build and start everything
docker compose up --build
```

When you see `Board Game Night Planner API listening on port 3000`, open
<http://localhost:3000/health>. Expected response: `{"status":"ok","database":"up"}`.

Then open **<http://localhost:8080>** for the web UI (a static frontend served
by nginx, which proxies its `/api/*` calls to the backend container — see
`frontend/`). Change the published port with `FRONTEND_PORT` in `.env`.

Stop with `Ctrl+C` or, from another terminal:

```bash
docker compose down        # stops containers, KEEPS the data (named volume)
docker compose down -v     # stops containers AND DELETES the data volume
```

## Configuration (environment variables)

Configuration lives in `.env` (not committed to Git; see `.env.example`).

| Variable      | Used by          | Description                                      | Example             |
|---------------|------------------|--------------------------------------------------|---------------------|
| `PORT`        | backend          | Port the app listens on inside the container     | `3000`              |
| `HOST_PORT`   | compose          | Port published on your machine                   | `3000`              |
| `FRONTEND_PORT` | compose        | Port the web UI is published on                  | `8080`              |
| `DB_USER`     | db, backend      | PostgreSQL user                                  | `bgn_user`          |
| `DB_PASSWORD` | db, backend      | PostgreSQL password                              | `change_me_please`  |
| `DB_NAME`     | db, backend      | PostgreSQL database name                         | `board_game_night`  |

`DB_HOST` is set to `db` and `DB_PORT` to `5432` directly in `docker-compose.yml`,
because they describe the Docker network, not a personal setting.

If port 3000 is already taken on your machine, change `HOST_PORT` (for example to `3001`)
and use `http://localhost:3001`.

## API

Full documentation with request/response examples: **[docs/API.md](docs/API.md)**

| Method | Path                | Description                  |
|--------|---------------------|------------------------------|
| GET    | `/health`           | Health check (API + DB)      |
| GET    | `/api/games`        | List games                   |
| GET    | `/api/games/:id`    | Get game by ID               |
| POST   | `/api/games`        | Create game                  |
| PUT    | `/api/games/:id`    | Update game                  |
| DELETE | `/api/games/:id`    | Delete game                  |
| GET    | `/api/sessions`     | List sessions                |
| GET    | `/api/sessions/:id` | Get session by ID            |
| POST   | `/api/sessions`     | Create session               |
| PUT    | `/api/sessions/:id` | Update session               |
| DELETE | `/api/sessions/:id` | Delete session               |

## Postman

1. Start the app (`docker compose up --build`).
2. In Postman: **Import** → `postman/BoardGameNight.postman_collection.json`.
3. Run the whole collection with the **Collection Runner** (folders `0` to `4`, in order),
   or send requests one by one. The collection variables `gameId` and `sessionId` are
   filled automatically by the "Create" requests.
4. The base URL is the collection variable `baseUrl` (default `http://localhost:3000`).

The collection contains 21 requests and 34 automated tests covering every endpoint,
validation errors (400), not found (404) and conflicts (409).

## Verifying data persistence

```bash
# create a game, then remove the containers
curl -X POST http://localhost:3000/api/games -H "Content-Type: application/json" \
  -d '{"name":"Azul","min_players":2,"max_players":4,"play_time_minutes":45}'
docker compose down

# start again: the game is still there because of the named volume "pgdata"
docker compose up -d
curl http://localhost:3000/api/games

# inspect the volume / database
docker volume ls
docker compose exec db psql -U bgn_user -d board_game_night -c "SELECT id, name FROM games;"
```

## Useful Docker commands

```bash
docker compose ps                  # running services and their health
docker compose logs -f backend     # follow backend logs
docker compose exec backend sh     # shell inside the backend container
docker compose build --no-cache    # rebuild the image from scratch
docker network ls                  # shows <project>_bgn-network
```

## Project structure

```
board-game-night-planner/
├── backend/
│   ├── Dockerfile              # image for the Node.js backend
│   ├── .dockerignore
│   ├── package.json
│   ├── package-lock.json
│   └── src/
│       ├── server.js           # entry point: wait for DB, create tables, start HTTP
│       ├── app.js              # Express app, routes and error handling
│       ├── db.js               # PostgreSQL connection pool, retry and schema init
│       ├── schema.sql          # table definitions (idempotent)
│       ├── routes/
│       │   ├── games.js        # CRUD for games
│       │   └── sessions.js     # CRUD for sessions
│       ├── middleware/
│       │   ├── parseId.js      # validates :id parameters
│       │   └── errorHandler.js # 404 handler and central error handler
│       └── utils/
│           ├── validators.js   # request body validation
│           ├── asyncHandler.js
│           └── httpError.js
├── docs/
│   └── API.md                  # API documentation
├── postman/
│   └── BoardGameNight.postman_collection.json
├── docker-compose.yml          # db + backend, network, volume, healthchecks
├── .env.example                # template for the environment variables
├── .gitignore
└── README.md
```

## Design notes

- **Raw SQL with parameterized queries** (`$1, $2, ...`) via the `pg` driver: no ORM, so every
  query is visible and protected against SQL injection.
- **Foreign key `ON DELETE RESTRICT`**: a game that still has sessions cannot be deleted
  (the API answers `409 Conflict`), which prevents orphaned sessions.
- **Backend image** is based on `node:20-alpine`, installs only production dependencies with
  `npm ci --omit=dev`, copies `package*.json` before the source to benefit from layer caching,
  and runs as the non-root `node` user.
- **`PUT` means full update**: the body must contain all required fields, as in `POST`.
