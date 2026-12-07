-- FitnessProgress – adatbázis séma (SQLite; Postgres/MySQL-re is egyszerűen átírható)
-- A szerver (server.js) induláskor automatikusan létrehozza.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  pass_salt   TEXT NOT NULL,
  pass_hash   TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);

-- Felhasználónkénti adatok (kalória, profil, edzéstervek, edzéselőzmény, beállítások...)
CREATE TABLE IF NOT EXISTS kv (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  value       TEXT NOT NULL,          -- JSON
  updated_at  INTEGER NOT NULL,       -- az utolsó módosítás ideje (ms)
  PRIMARY KEY (user_id, key)
);
CREATE INDEX IF NOT EXISTS idx_kv_updated ON kv(user_id, updated_at);

-- Elvégzett edzések külön táblában is (lekérdezhető, statisztikához)
CREATE TABLE IF NOT EXISTS workouts (
  id          TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id     TEXT,
  name        TEXT,
  done_at     INTEGER NOT NULL,
  duration_s  INTEGER,
  sets        INTEGER,
  data        TEXT NOT NULL,          -- teljes JSON (gyakorlatok, súlyok)
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_workouts_time ON workouts(user_id, done_at);

-- Csoportok (a csoport dokumentum JSON-ben; a tagság külön táblában az gyors jogosultság-ellenőrzéshez)
CREATE TABLE IF NOT EXISTS groups (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  is_public   INTEGER NOT NULL DEFAULT 0,
  data        TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  PRIMARY KEY (group_id, email)
);
CREATE INDEX IF NOT EXISTS idx_gm_email ON group_members(email);

-- Értesítések (alkalmazáson belüli értesítési központ + push forrása)
CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT,
  url         TEXT,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_notif_time ON notifications(user_id, created_at);

-- Web Push feliratkozások (egy felhasználónak több eszköze lehet)
CREATE TABLE IF NOT EXISTS push_subs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  secret      TEXT NOT NULL,
  last_seen   INTEGER NOT NULL DEFAULT 0,   -- eddig a pontig kapta meg az eszköz az értesítéseket
  created_at  INTEGER NOT NULL
);

-- Edzés-emlékeztetők naplója (naponta legfeljebb egy)
CREATE TABLE IF NOT EXISTS reminder_log (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day         TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);
