'use strict';

const session = require('express-session');
const { db } = require('../db');

/**
 * A tiny SQLite-backed session store so sessions survive restarts and
 * production does not rely on express-session's in-memory store.
 */
class SqliteSessionStore extends session.Store {
  constructor(options = {}) {
    super();
    this.cleanupIntervalMs = options.cleanupIntervalMs || 15 * 60 * 1000;
    this.statements = {
      get: db.prepare('SELECT sess, expires_at FROM sessions WHERE sid = ?'),
      set: db.prepare(
        `INSERT INTO sessions (sid, sess, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires_at = excluded.expires_at`
      ),
      destroy: db.prepare('DELETE FROM sessions WHERE sid = ?'),
      touch: db.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?'),
      cleanup: db.prepare('DELETE FROM sessions WHERE expires_at < ?')
    };

    const timer = setInterval(() => this.cleanup(), this.cleanupIntervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    this.timer = timer;
  }

  expiryFor(sess) {
    const cookieExpires = sess && sess.cookie && sess.cookie.expires;
    if (cookieExpires) return new Date(cookieExpires).getTime();
    const maxAge = sess && sess.cookie && sess.cookie.maxAge;
    return Date.now() + (maxAge || 1000 * 60 * 60 * 8);
  }

  get(sid, callback) {
    try {
      const row = this.statements.get.get(sid);
      if (!row) return callback(null, null);
      if (Number(row.expires_at) < Date.now()) {
        this.statements.destroy.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.sess));
    } catch (error) {
      return callback(error);
    }
  }

  set(sid, sess, callback) {
    try {
      this.statements.set.run(sid, JSON.stringify(sess), this.expiryFor(sess));
      return callback ? callback(null) : undefined;
    } catch (error) {
      return callback ? callback(error) : undefined;
    }
  }

  destroy(sid, callback) {
    try {
      this.statements.destroy.run(sid);
      return callback ? callback(null) : undefined;
    } catch (error) {
      return callback ? callback(error) : undefined;
    }
  }

  touch(sid, sess, callback) {
    try {
      this.statements.touch.run(this.expiryFor(sess), sid);
      return callback ? callback(null) : undefined;
    } catch (error) {
      return callback ? callback(error) : undefined;
    }
  }

  cleanup() {
    try {
      this.statements.cleanup.run(Date.now());
    } catch {
      /* non-fatal */
    }
  }
}

module.exports = { SqliteSessionStore };
