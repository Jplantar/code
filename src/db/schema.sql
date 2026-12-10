-- ============================================================
-- TVET Trainer Certification Monitoring System
-- SQLite schema (idempotent - safe to run repeatedly)
-- ============================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admins (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  last_login_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS certificate_categories (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  code            TEXT UNIQUE COLLATE NOCASE,
  description     TEXT,
  validity_months INTEGER NOT NULL DEFAULT 36 CHECK (validity_months BETWEEN 1 AND 120),
  validity_unit   TEXT NOT NULL DEFAULT 'months' CHECK (validity_unit IN ('days', 'months')),
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS trainers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  trainer_code   TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name      TEXT NOT NULL,
  contact_number TEXT NOT NULL,
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  address        TEXT,
  notes          TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS certificates (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  trainer_id         INTEGER NOT NULL REFERENCES trainers(id) ON DELETE CASCADE ON UPDATE CASCADE,
  category_id        INTEGER NOT NULL REFERENCES certificate_categories(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  certificate_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
  issue_date         TEXT NOT NULL,
  expiration_date    TEXT NOT NULL,
  notes              TEXT,
  file_name          TEXT,
  file_original_name TEXT,
  file_mime          TEXT,
  file_size          INTEGER,
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (date(expiration_date) >= date(issue_date))
);

CREATE TABLE IF NOT EXISTS email_notifications (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  certificate_id   INTEGER NOT NULL REFERENCES certificates(id) ON DELETE CASCADE ON UPDATE CASCADE,
  recipient_email  TEXT NOT NULL,
  notification_type TEXT NOT NULL DEFAULT 'expiry_reminder',
  period_key       TEXT NOT NULL,
  subject          TEXT NOT NULL,
  body             TEXT,
  status           TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  error_message    TEXT,
  sent_at          TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (certificate_id, notification_type, period_key)
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  sid        TEXT PRIMARY KEY,
  sess       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trainers_name ON trainers(full_name);
CREATE INDEX IF NOT EXISTS idx_trainers_created ON trainers(created_at);
CREATE INDEX IF NOT EXISTS idx_certificates_trainer ON certificates(trainer_id);
CREATE INDEX IF NOT EXISTS idx_certificates_category ON certificates(category_id);
CREATE INDEX IF NOT EXISTS idx_certificates_expiration ON certificates(expiration_date);
CREATE INDEX IF NOT EXISTS idx_certificates_number ON certificates(certificate_number);
CREATE INDEX IF NOT EXISTS idx_notifications_certificate ON email_notifications(certificate_id);
CREATE INDEX IF NOT EXISTS idx_notifications_status ON email_notifications(status);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

INSERT INTO settings(key, value) VALUES
  ('org_name', 'TVET Trainer Certification Monitoring System'),
  ('notification_email', ''),
  ('notifications_enabled', '1'),
  ('reminder_days', '90')
ON CONFLICT(key) DO NOTHING;
