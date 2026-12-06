-- Safe to run on every start. Only creates what is missing.

CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  used        BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS businesses (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  week_start  SMALLINT NOT NULL DEFAULT 0,   -- 0 = Sunday, 1 = Monday
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roles (
  id          SERIAL PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT 'teal',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS roles_biz_idx ON roles(business_id);

CREATE TABLE IF NOT EXISTS members (
  id            SERIAL PRIMARY KEY,
  business_id   INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email         TEXT NOT NULL,
  name          TEXT NOT NULL,
  access        TEXT NOT NULL DEFAULT 'employee' CHECK (access IN ('owner','manager','employee')),
  role_id       INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  color         TEXT NOT NULL DEFAULT 'teal',
  invite_token  TEXT UNIQUE,
  cal_token     TEXT UNIQUE,
  invited_at    TIMESTAMPTZ,
  joined_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, email)
);
CREATE INDEX IF NOT EXISTS members_user_idx ON members(user_id);

CREATE TABLE IF NOT EXISTS templates (
  id            SERIAL PRIMARY KEY,
  business_id   INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  start_time    TEXT NOT NULL,
  end_time      TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  role_id       INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  color         TEXT NOT NULL DEFAULT 'teal',
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS templates_biz_idx ON templates(business_id);

CREATE TABLE IF NOT EXISTS shifts (
  id            SERIAL PRIMARY KEY,
  business_id   INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id     INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  day           DATE NOT NULL,
  start_time    TEXT NOT NULL,
  end_time      TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  role_id       INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  template_id   INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shifts_biz_day_idx ON shifts(business_id, day);
CREATE INDEX IF NOT EXISTS shifts_member_day_idx ON shifts(member_id, day);

-- A week becomes visible to the team once it is published.
CREATE TABLE IF NOT EXISTS weeks (
  business_id     INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  week_start      DATE NOT NULL,
  published_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_members INTEGER[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (business_id, week_start)
);

-- What the team actually sees: a copy of each published week, taken when the manager hits Publish.
-- Edits after that stay in "shifts" (the manager's working copy) until the week is published again.
CREATE TABLE IF NOT EXISTS posted_shifts (
  id            INTEGER NOT NULL,
  business_id   INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id     INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  day           DATE NOT NULL,
  start_time    TEXT NOT NULL,
  end_time      TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  role_id       INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  template_id   INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  notes         TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (id, day)
);
CREATE INDEX IF NOT EXISTS posted_biz_day_idx ON posted_shifts(business_id, day);
CREATE INDEX IF NOT EXISTS posted_member_day_idx ON posted_shifts(member_id, day);

-- Weeks published before posted_shifts existed: copy what's there now, once.
ALTER TABLE weeks ADD COLUMN IF NOT EXISTS snapshot_ready BOOLEAN NOT NULL DEFAULT false;
INSERT INTO posted_shifts (id, business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
  SELECT s.id, s.business_id, s.member_id, s.day, s.start_time, s.end_time, s.break_minutes, s.role_id, s.template_id, s.notes
    FROM shifts s JOIN weeks w ON w.business_id = s.business_id AND s.day >= w.week_start AND s.day < w.week_start + 7
   WHERE NOT w.snapshot_ready
ON CONFLICT (id, day) DO NOTHING;
UPDATE weeks SET snapshot_ready = true WHERE NOT snapshot_ready;
