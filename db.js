'use strict';

const sqlite3 = require('sqlite3').verbose();
const bcrypt  = require('bcryptjs');
const path    = require('path');
const fs      = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new sqlite3.Database(path.join(DATA_DIR, 'galeria.db'));

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS albums (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    description TEXT    DEFAULT '',
    tags        TEXT    DEFAULT '',
    created_at  TEXT    NOT NULL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS photos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    album_id      INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    filename      TEXT    NOT NULL,
    thumbnail     TEXT    DEFAULT '',
    original_name TEXT    DEFAULT '',
    size          INTEGER DEFAULT 0,
    tags          TEXT    DEFAULT '',
    taken_at      TEXT,
    created_at    TEXT    NOT NULL
  )`);

  // Contraseña por defecto: "galeria123"  — cámbiala en Ajustes
  const defaultHash = bcrypt.hashSync('galeria123', 10);
  db.run(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('password_hash', ?)`,
    [defaultHash]
  );
});

module.exports = db;
