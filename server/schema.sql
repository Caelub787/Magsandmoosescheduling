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

-- What each person would like: hours per week and anything else they want the manager to know.
ALTER TABLE members ADD COLUMN IF NOT EXISTS pref_hours INTEGER;
ALTER TABLE members ADD COLUMN IF NOT EXISTS pref_notes TEXT NOT NULL DEFAULT '';
-- Templates can say which days they run and how many people they need, for "Fill the week".
ALTER TABLE templates ADD COLUMN IF NOT EXISTS days INTEGER[] NOT NULL DEFAULT '{}';
ALTER TABLE templates ADD COLUMN IF NOT EXISTS staff INTEGER NOT NULL DEFAULT 1;

-- Times someone can't work ('off') or would like to work ('prefer').
-- Either repeats on some weekdays (days) or is a single date (on_date). No times = all day.
CREATE TABLE IF NOT EXISTS availability (
  id           SERIAL PRIMARY KEY,
  business_id  INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id    INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT 'off',
  days         INTEGER[] NOT NULL DEFAULT '{}',
  on_date      DATE,
  start_time   TEXT,
  end_time     TEXT,
  template_id  INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS availability_biz_idx ON availability(business_id);

CREATE TABLE IF NOT EXISTS time_off (
  id           SERIAL PRIMARY KEY,
  business_id  INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id    INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  start_date   DATE NOT NULL,
  end_date     DATE NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending',
  decided_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS time_off_biz_idx ON time_off(business_id, end_date);

-- Shifts a manager wants someone to always have, like "Sam opens every Monday".
CREATE TABLE IF NOT EXISTS regular_shifts (
  id            SERIAL PRIMARY KEY,
  business_id   INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id     INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  template_id   INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  days          INTEGER[] NOT NULL DEFAULT '{}',
  start_time    TEXT NOT NULL,
  end_time      TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  role_id       INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS regular_biz_idx ON regular_shifts(business_id);

-- Reminder emails before shifts. Times on the schedule are local to the business, so we keep its time zone.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS timezone TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS reminder_hours INTEGER;
CREATE TABLE IF NOT EXISTS reminders_sent (
  shift_id    INTEGER NOT NULL,
  day         DATE NOT NULL,
  start_time  TEXT NOT NULL,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shift_id, day, start_time)
);

-- People the site admin has allowed to set up their own business.
CREATE TABLE IF NOT EXISTS approved_emails (
  email       TEXT PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT '',
  added_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- People who get first pick of a template's shifts when filling the week (in order).
ALTER TABLE templates ADD COLUMN IF NOT EXISTS priority INTEGER[] NOT NULL DEFAULT '{}';

-- Open template shifts the manager said aren't needed on a given day.
CREATE TABLE IF NOT EXISTS open_skips (
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  day         DATE NOT NULL,
  count       INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (template_id, day)
);
CREATE INDEX IF NOT EXISTS open_skips_biz_day_idx ON open_skips(business_id, day);

-- Plans. Every business gets a free trial, then needs a plan (paid on the website or in the iPhone app).
-- Businesses that already existed get their trial starting now.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '3 days');
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_tier TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_period TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_source TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_status TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_ends_at TIMESTAMPTZ;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS plan_cancels BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS stripe_customer TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS stripe_sub TEXT;
-- The site admin can let a business use the app for free.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS free_forever BOOLEAN NOT NULL DEFAULT false;

-- Phones that get push notifications from the iPhone app.
CREATE TABLE IF NOT EXISTS devices (
  token       TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform    TEXT NOT NULL DEFAULT 'ios',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS devices_user_idx ON devices(user_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_notifications BOOLEAN NOT NULL DEFAULT TRUE;

-- Small settings for the whole app, like when plans were turned on.
CREATE TABLE IF NOT EXISTS app_settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
