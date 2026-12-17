# Board Game Night Planner — API Documentation (v2.0)

Base URL (via Docker + nginx): `http://localhost:8080/api`  
Direct backend URL: `http://localhost:3000/api`

All authenticated requests must include the header:
```http
Authorization: Bearer <jwt_token>
```

---

## Health

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Returns `{ "status": "ok", "database": "up" }` when PostgreSQL is reachable. |

---

## Authentication (5 endpoints)

No demo accounts or hardcoded credentials are included. Register your own account via `/api/auth/signup`.

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/signup` | Public | Register a new user (`username`, `email`, `password` min 8 chars). Returns `201` with `{ token, user }`. |
| `POST` | `/api/auth/login` | Public | Authenticate (`email`, `password`). Returns `200` with `{ token, user }`. |
| `POST` | `/api/auth/logout` | Required | Logs out current session (`200`). Client clears token. |
| `GET` | `/api/auth/me` | Required | Returns the currently authenticated user profile. |
| `PATCH` | `/api/auth/me` | Required | Updates the authenticated user's `username` and returns a refreshed token. |

---

## Games (5 endpoints)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/games` | Optional | List games with search, filters, sorting, and pagination. Guests see only `is_public = true` games; authenticated users also see their own private games. |
| `GET` | `/api/games/:id` | Optional | Fetch one game. Returns `403` if private and requester is not the owner. |
| `POST` | `/api/games` | Required | Create a game (`name`, `min_players`, `max_players`, `play_time_minutes`, `complexity` 1–5, `owner?`, `is_public?`). |
| `PUT` | `/api/games/:id` | Required (Owner/Admin) | Full update of a game you own. Returns `403` otherwise. |
| `DELETE` | `/api/games/:id` | Required (Owner/Admin) | Delete a game you own. Returns `409` if used by existing sessions. |

**Query parameters for `GET /api/games`:**
- `search` — case-insensitive substring match on `name`
- `players` — positive integer matching `min_players <= players <= max_players`
- `complexity` — integer `1..5`
- `owner` — case-insensitive substring match on `owner`
- `mine` — `true` (authenticated only) to return only games you created
- `sort` — `id`, `name`, `complexity`, `play_time_minutes`, `created_at`
- `order` — `asc` or `desc`
- `page` (default `1`), `limit` (default `12`, max `50`)

Response shape:
```json
{
  "data": [ ... ],
  "pagination": { "page": 1, "limit": 9, "total": 12, "totalPages": 2 }
}
```

---

## Sessions (5 endpoints)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/sessions` | Optional | List sessions with `game_name`, `rsvp_count`, and (when authenticated) `my_rsvp`. Supports search, filters, sorting, and pagination. |
| `GET` | `/api/sessions/:id` | Optional | Get one session by ID. |
| `POST` | `/api/sessions` | Required | Schedule a session (`title`, `game_id`, `scheduled_at` ISO-8601, `location`, `host?`, `max_attendees?`, `status?`, `notes?`). |
| `PUT` | `/api/sessions/:id` | Required (Host/Admin) | Update a session you host. Returns `403` otherwise. |
| `DELETE` | `/api/sessions/:id` | Required (Host/Admin) | Delete a session you host (cascades RSVPs). |

**Query parameters for `GET /api/sessions`:**
- `search` — matches `title` or `location`
- `status` — `planned`, `completed`, or `cancelled`
- `game_id` — positive integer
- `host` — case-insensitive substring match on `host`
- `mine` — `true` (authenticated only) to show sessions you host
- `sort` — `scheduled_at`, `title`, `created_at`
- `order` — `asc` or `desc`
- `page`, `limit`

---

## RSVPs (3 endpoints)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/sessions/:id/rsvps` | Optional | List attendees (`username`, `status`, `updated_at`) for a session. |
| `POST` | `/api/sessions/:id/rsvp` | Required | Create/update your RSVP (`status`: `going`, `maybe`, or `declined`). Enforces `max_attendees` and `planned` status (`409`). |
| `DELETE` | `/api/sessions/:id/rsvp` | Required | Remove your RSVP from a session (`204`). |

---

## Common HTTP Status Codes

- `200 OK` / `201 Created` / `204 No Content`
- `400 Bad Request` — validation errors (`{ error, details[] }`)
- `401 Unauthorized` — missing, invalid, or expired JWT
- `403 Forbidden` — authenticated user does not own the resource
- `404 Not Found` — resource or route does not exist
- `409 Conflict` — duplicate game/user, game still referenced by sessions, or session full
