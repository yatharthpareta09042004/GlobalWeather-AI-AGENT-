import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * SQLite persistence layer for favorite cities, conversation history, weather snapshots, and alerts.
 */
export class WeatherStore {
  /**
   * @param {string} [dbPath]
   */
  constructor(dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'aegis.sqlite')) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS favorites (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        city TEXT NOT NULL,
        normalized_key TEXT NOT NULL UNIQUE,
        region TEXT,
        country TEXT,
        latitude REAL,
        longitude REAL,
        timezone TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tools_used TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_history_session ON history(session_id, id);

      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        city TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        details TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'auto',
        acknowledged INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_alerts_ack ON alerts(acknowledged, id);

      CREATE TABLE IF NOT EXISTS weather_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        favorite_id INTEGER,
        city TEXT NOT NULL,
        country TEXT,
        condition TEXT,
        temperature_c REAL,
        feels_like_c REAL,
        humidity_percent REAL,
        wind_kmh REAL,
        min_c REAL,
        max_c REAL,
        rain_chance_percent REAL,
        checked_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_city ON weather_snapshots(city, id);
    `);
  }

  listFavorites() {
    return this.db
      .prepare(
        'SELECT id, city, region, country, latitude, longitude, timezone, created_at FROM favorites ORDER BY id DESC'
      )
      .all()
      .map((row) => ({ ...row }));
  }

  addFavorite({ city, region = null, country = null, latitude = null, longitude = null, timezone = null }) {
    const cleanCity = String(city ?? '').trim();
    if (!cleanCity) {
      throw new Error('City name is required.');
    }
    const normalizedKey = cleanCity.toLowerCase();
    const now = new Date().toISOString();

    const existing = this.db
      .prepare(
        'SELECT id, city, region, country, latitude, longitude, timezone, created_at FROM favorites WHERE normalized_key = ?'
      )
      .get(normalizedKey);

    if (existing) {
      return { ...existing, alreadyExists: true };
    }

    const info = this.db
      .prepare(
        `INSERT INTO favorites (city, normalized_key, region, country, latitude, longitude, timezone, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(cleanCity, normalizedKey, region, country, latitude, longitude, timezone, now);

    return {
      id: Number(info.lastInsertRowid),
      city: cleanCity,
      region,
      country,
      latitude,
      longitude,
      timezone,
      created_at: now,
      alreadyExists: false,
    };
  }

  removeFavorite(id) {
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return false;
    }
    const info = this.db.prepare('DELETE FROM favorites WHERE id = ?').run(numericId);
    return info.changes > 0;
  }

  addHistoryEntry({ sessionId = 'default', role, content, toolsUsed = null }) {
    const now = new Date().toISOString();
    const serializedTools = toolsUsed ? JSON.stringify(toolsUsed) : null;
    const info = this.db
      .prepare(
        'INSERT INTO history (session_id, role, content, tools_used, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(String(sessionId), String(role), String(content), serializedTools, now);

    return {
      id: Number(info.lastInsertRowid),
      session_id: String(sessionId),
      role: String(role),
      content: String(content),
      tools_used: toolsUsed,
      created_at: now,
    };
  }

  listHistory({ sessionId = 'default', limit = 50 } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const rows = this.db
      .prepare(
        `SELECT id, session_id, role, content, tools_used, created_at
         FROM history
         WHERE session_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(String(sessionId), safeLimit);

    return rows.reverse().map((row) => ({
      ...row,
      tools_used: row.tools_used ? JSON.parse(row.tools_used) : null,
    }));
  }

  listSessions({ limit = 30 } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const rows = this.db
      .prepare(
        `SELECT
           session_id,
           COUNT(*) AS message_count,
           MAX(created_at) AS last_active,
           (
             SELECT content
             FROM history h2
             WHERE h2.session_id = h1.session_id AND h2.role = 'user'
             ORDER BY h2.id ASC
             LIMIT 1
           ) AS preview
         FROM history h1
         GROUP BY session_id
         ORDER BY MAX(id) DESC
         LIMIT ?`
      )
      .all(safeLimit);

    return rows.map((row) => ({
      session_id: row.session_id,
      message_count: Number(row.message_count),
      last_active: row.last_active,
      preview: row.preview || 'Conversation',
    }));
  }

  clearHistory(sessionId = 'default') {
    const info = this.db.prepare('DELETE FROM history WHERE session_id = ?').run(String(sessionId));
    return info.changes;
  }

  recordSnapshot({
    favoriteId = null,
    city,
    country = null,
    condition = null,
    temperatureC = null,
    feelsLikeC = null,
    humidityPercent = null,
    windKmh = null,
    minC = null,
    maxC = null,
    rainChancePercent = null,
  }) {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        `INSERT INTO weather_snapshots (
           favorite_id, city, country, condition, temperature_c, feels_like_c,
           humidity_percent, wind_kmh, min_c, max_c, rain_chance_percent, checked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        favoriteId,
        String(city),
        country,
        condition,
        temperatureC,
        feelsLikeC,
        humidityPercent,
        windKmh,
        minC,
        maxC,
        rainChancePercent,
        now
      );

    return {
      id: Number(info.lastInsertRowid),
      favorite_id: favoriteId,
      city: String(city),
      country,
      condition,
      temperature_c: temperatureC,
      feels_like_c: feelsLikeC,
      humidity_percent: humidityPercent,
      wind_kmh: windKmh,
      min_c: minC,
      max_c: maxC,
      rain_chance_percent: rainChancePercent,
      checked_at: now,
    };
  }

  listSnapshots({ city, limit = 30 } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 200);
    if (city) {
      return this.db
        .prepare(
          `SELECT * FROM weather_snapshots WHERE lower(city) = lower(?) ORDER BY id DESC LIMIT ?`
        )
        .all(String(city), safeLimit)
        .map((row) => ({ ...row }));
    }
    return this.db
      .prepare('SELECT * FROM weather_snapshots ORDER BY id DESC LIMIT ?')
      .all(safeLimit)
      .map((row) => ({ ...row }));
  }

  recordAlert({ city, severity = 'warning', title, details, source = 'auto' }) {
    const existing = this.db
      .prepare(
        `SELECT id, city, severity, title, details, source, acknowledged, created_at
         FROM alerts
         WHERE lower(city) = lower(?) AND title = ? AND acknowledged = 0
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(String(city), String(title));

    if (existing) {
      return { ...existing, acknowledged: Boolean(existing.acknowledged), isNew: false };
    }

    const now = new Date().toISOString();
    const info = this.db
      .prepare(
        `INSERT INTO alerts (city, severity, title, details, source, acknowledged, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`
      )
      .run(String(city), String(severity), String(title), String(details), String(source), now);

    return {
      id: Number(info.lastInsertRowid),
      city: String(city),
      severity: String(severity),
      title: String(title),
      details: String(details),
      source: String(source),
      acknowledged: false,
      created_at: now,
      isNew: true,
    };
  }

  listAlerts({ includeAcknowledged = false, limit = 50 } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const sql = includeAcknowledged
      ? 'SELECT id, city, severity, title, details, source, acknowledged, created_at FROM alerts ORDER BY id DESC LIMIT ?'
      : 'SELECT id, city, severity, title, details, source, acknowledged, created_at FROM alerts WHERE acknowledged = 0 ORDER BY id DESC LIMIT ?';

    return this.db
      .prepare(sql)
      .all(safeLimit)
      .map((row) => ({
        ...row,
        acknowledged: Boolean(row.acknowledged),
      }));
  }

  acknowledgeAlert(id) {
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return false;
    }
    const info = this.db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ?').run(numericId);
    return info.changes > 0;
  }

  getDatabaseOverview() {
    const count = (sql) => Number(this.db.prepare(sql).get()?.total ?? 0);

    let sizeBytes = null;
    if (this.dbPath !== ':memory:') {
      try {
        sizeBytes = fs.statSync(this.dbPath).size;
      } catch {
        sizeBytes = null;
      }
    }

    return {
      engine: 'node:sqlite',
      dbPath: this.dbPath,
      sizeBytes,
      counts: {
        favorites: count('SELECT COUNT(*) AS total FROM favorites'),
        history: count('SELECT COUNT(*) AS total FROM history'),
        sessions: count('SELECT COUNT(DISTINCT session_id) AS total FROM history'),
        alerts: count('SELECT COUNT(*) AS total FROM alerts'),
        activeAlerts: count('SELECT COUNT(*) AS total FROM alerts WHERE acknowledged = 0'),
        weatherSnapshots: count('SELECT COUNT(*) AS total FROM weather_snapshots'),
      },
      sessions: this.listSessions({ limit: 20 }),
      recentSnapshots: this.listSnapshots({ limit: 15 }),
      recentAlerts: this.listAlerts({ includeAcknowledged: true, limit: 15 }),
    };
  }

  exportAll() {
    return {
      exportedAt: new Date().toISOString(),
      favorites: this.listFavorites(),
      sessions: this.listSessions({ limit: 100 }),
      alerts: this.listAlerts({ includeAcknowledged: true, limit: 200 }),
      weatherSnapshots: this.listSnapshots({ limit: 200 }),
    };
  }

  close() {
    this.db.close();
  }
}
