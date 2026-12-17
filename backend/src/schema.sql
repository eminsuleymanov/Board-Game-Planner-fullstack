-- Board Game Night Planner: database schema (idempotent, safe to run on every start)

CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    username      VARCHAR(50)  NOT NULL UNIQUE,
    email         VARCHAR(120) NOT NULL UNIQUE,
    password_hash TEXT         NOT NULL,
    role          VARCHAR(20)  NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS games (
    id                SERIAL PRIMARY KEY,
    name              VARCHAR(100) NOT NULL UNIQUE,
    min_players       INTEGER      NOT NULL CHECK (min_players >= 1),
    max_players       INTEGER      NOT NULL,
    play_time_minutes INTEGER      NOT NULL CHECK (play_time_minutes > 0),
    complexity        SMALLINT     NOT NULL DEFAULT 2 CHECK (complexity BETWEEN 1 AND 5),
    owner             VARCHAR(100),
    is_public         BOOLEAN      NOT NULL DEFAULT TRUE,
    created_by        INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT games_players_range CHECK (max_players >= min_players)
);

-- Safe migrations for existing databases created with v1 schema
ALTER TABLE games ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE games ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS sessions (
    id            SERIAL PRIMARY KEY,
    title         VARCHAR(150) NOT NULL,
    game_id       INTEGER      NOT NULL REFERENCES games(id) ON DELETE RESTRICT,
    host_id       INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    scheduled_at  TIMESTAMPTZ  NOT NULL,
    location      VARCHAR(150) NOT NULL,
    host          VARCHAR(100) NOT NULL,
    max_attendees INTEGER      CHECK (max_attendees IS NULL OR max_attendees >= 1),
    status        VARCHAR(20)  NOT NULL DEFAULT 'planned'
                  CHECK (status IN ('planned', 'completed', 'cancelled')),
    notes         TEXT,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS host_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS session_rsvps (
    id         SERIAL PRIMARY KEY,
    session_id INTEGER     NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    user_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status     VARCHAR(20) NOT NULL DEFAULT 'going'
               CHECK (status IN ('going', 'maybe', 'declined')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_games_created_by ON games(created_by);
CREATE INDEX IF NOT EXISTS idx_sessions_game_id ON sessions(game_id);
CREATE INDEX IF NOT EXISTS idx_sessions_host_id ON sessions(host_id);
CREATE INDEX IF NOT EXISTS idx_sessions_scheduled_at ON sessions(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_rsvps_session_id ON session_rsvps(session_id);
CREATE INDEX IF NOT EXISTS idx_rsvps_user_id ON session_rsvps(user_id);
