'use strict';

const express      = require('express');
const session      = require('express-session');
const SQLiteStore  = require('connect-sqlite3')(session);
const bcrypt       = require('bcryptjs');
const multer       = require('multer');
const path         = require('path');
const fs           = require('fs');
const exifr        = require('exifr');
const sharp        = require('sharp');
const db           = require('./db');

const app  = express();
const PORT = process.env.PORT || 3001;

// ── Directorios ────────────────────────────────────────────────
const UPLOADS_DIR   = path.join(__dirname, 'uploads');
const THUMBS_DIR    = path.join(__dirname, 'uploads', 'thumbs');
const DATA_DIR      = path.join(__dirname, 'data');
[UPLOADS_DIR, THUMBS_DIR, DATA_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));

// ── Middleware ─────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));

app.use(session({
  store : new SQLiteStore({ db: 'sessions.db', dir: DATA_DIR }),
  secret: process.env.SESSION_SECRET || 'galeria-pi-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 } // 7 días
}));

// ── Multer ─────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename   : (req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const name = Date.now() + '-' + Math.random().toString(36).slice(2) + ext;
    cb(null, name);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.heif'];
    cb(null, allowed.includes(path.extname(file.originalname).toLowerCase()));
  }
});

// ── Auth middleware ────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  res.status(401).json({ error: 'No autorizado' });
}

// ── Thumbnail helper ───────────────────────────────────────────
async function makeThumbnail(filename) {
  const src  = path.join(UPLOADS_DIR, filename);
  const ext  = path.extname(filename).toLowerCase();
  const base = path.basename(filename, ext);
  const dest = path.join(THUMBS_DIR, base + '.webp');
  try {
    await sharp(src).resize(400, 400, { fit: 'cover' }).webp({ quality: 75 }).toFile(dest);
    return 'thumbs/' + base + '.webp';
  } catch {
    return filename;
  }
}

// ═══════════════════════════════════════════════════════════════
//  AUTH ROUTES
// ═══════════════════════════════════════════════════════════════

app.get('/api/auth/status', (req, res) => {
  res.json({ authenticated: !!(req.session && req.session.userId) });
});

app.post('/api/auth/login', (req, res) => {
  const { password } = req.body;
  db.get('SELECT * FROM settings WHERE key = "password_hash"', (err, row) => {
    if (err || !row) return res.status(500).json({ error: 'Error interno' });
    bcrypt.compare(password, row.value, (e, match) => {
      if (!match) return res.status(401).json({ error: 'Contraseña incorrecta' });
      req.session.userId = 1;
      res.json({ ok: true });
    });
  });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const { current, next } = req.body;
  if (!next || next.length < 4) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 4 caracteres' });
  db.get('SELECT * FROM settings WHERE key = "password_hash"', (err, row) => {
    if (err || !row) return res.status(500).json({ error: 'Error interno' });
    bcrypt.compare(current, row.value, (e, match) => {
      if (!match) return res.status(401).json({ error: 'Contraseña actual incorrecta' });
      const hash = bcrypt.hashSync(next, 10);
      db.run('UPDATE settings SET value = ? WHERE key = "password_hash"', [hash], err2 => {
        if (err2) return res.status(500).json({ error: 'Error al guardar' });
        res.json({ ok: true });
      });
    });
  });
});

// ═══════════════════════════════════════════════════════════════
//  ALBUMS ROUTES
// ═══════════════════════════════════════════════════════════════

app.get('/api/albums', requireAuth, (req, res) => {
  db.all(`
    SELECT a.*,
      COUNT(p.id) AS photo_count,
      MIN(p.thumbnail) AS cover
    FROM albums a
    LEFT JOIN photos p ON p.album_id = a.id
    GROUP BY a.id
    ORDER BY a.created_at DESC
  `, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/api/albums', requireAuth, (req, res) => {
  const { name, description, tags } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'El nombre es obligatorio' });
  db.run(
    'INSERT INTO albums (name, description, tags, created_at) VALUES (?, ?, ?, ?)',
    [name.trim(), description || '', tags || '', new Date().toISOString()],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      db.get('SELECT * FROM albums WHERE id = ?', [this.lastID], (e, row) => res.json(row));
    }
  );
});

app.get('/api/albums/:id', requireAuth, (req, res) => {
  db.get('SELECT * FROM albums WHERE id = ?', [req.params.id], (err, album) => {
    if (err || !album) return res.status(404).json({ error: 'Álbum no encontrado' });
    db.all('SELECT * FROM photos WHERE album_id = ? ORDER BY taken_at ASC, created_at ASC', [album.id], (e, photos) => {
      res.json({ ...album, photos: photos || [] });
    });
  });
});

app.put('/api/albums/:id', requireAuth, (req, res) => {
  const { name, description, tags } = req.body;
  db.run(
    'UPDATE albums SET name = ?, description = ?, tags = ? WHERE id = ?',
    [name, description || '', tags || '', req.params.id],
    err => {
      if (err) return res.status(500).json({ error: err.message });
      db.get('SELECT * FROM albums WHERE id = ?', [req.params.id], (e, row) => res.json(row));
    }
  );
});

app.delete('/api/albums/:id', requireAuth, (req, res) => {
  db.all('SELECT * FROM photos WHERE album_id = ?', [req.params.id], (err, photos) => {
    photos.forEach(p => {
      [path.join(UPLOADS_DIR, p.filename), path.join(THUMBS_DIR, path.basename(p.thumbnail || ''))].forEach(f => {
        try { fs.unlinkSync(f); } catch {}
      });
    });
    db.run('DELETE FROM photos WHERE album_id = ?', [req.params.id], () => {
      db.run('DELETE FROM albums WHERE id = ?', [req.params.id], () => res.json({ ok: true }));
    });
  });
});

// ═══════════════════════════════════════════════════════════════
//  PHOTOS ROUTES
// ═══════════════════════════════════════════════════════════════

app.post('/api/albums/:id/photos', requireAuth, upload.array('photos', 100), async (req, res) => {
  const albumId = req.params.id;
  const album   = await new Promise(r => db.get('SELECT id FROM albums WHERE id = ?', [albumId], (e, row) => r(row)));
  if (!album) return res.status(404).json({ error: 'Álbum no encontrado' });

  const results = [];
  for (const file of (req.files || [])) {
    let takenAt = null;
    try {
      const exif = await exifr.parse(file.path, { pick: ['DateTimeOriginal', 'CreateDate', 'GPSLatitude', 'GPSLongitude'] });
      if (exif) takenAt = (exif.DateTimeOriginal || exif.CreateDate || null)?.toISOString() || null;
    } catch {}

    const thumb = await makeThumbnail(file.filename);

    await new Promise(r => db.run(
      'INSERT INTO photos (album_id, filename, thumbnail, original_name, size, tags, taken_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [albumId, file.filename, thumb, file.originalname, file.size, '', takenAt, new Date().toISOString()],
      function(err) {
        if (!err) results.push({ id: this.lastID, filename: file.filename, thumbnail: thumb, taken_at: takenAt });
        r();
      }
    ));
  }
  res.json({ uploaded: results.length, photos: results });
});

app.put('/api/photos/:id', requireAuth, (req, res) => {
  const { tags } = req.body;
  db.run('UPDATE photos SET tags = ? WHERE id = ?', [tags || '', req.params.id], err => {
    if (err) return res.status(500).json({ error: err.message });
    db.get('SELECT * FROM photos WHERE id = ?', [req.params.id], (e, row) => res.json(row));
  });
});

app.delete('/api/photos/:id', requireAuth, (req, res) => {
  db.get('SELECT * FROM photos WHERE id = ?', [req.params.id], (err, photo) => {
    if (!photo) return res.status(404).json({ error: 'Foto no encontrada' });
    [path.join(UPLOADS_DIR, photo.filename), path.join(THUMBS_DIR, path.basename(photo.thumbnail || ''))].forEach(f => {
      try { fs.unlinkSync(f); } catch {}
    });
    db.run('DELETE FROM photos WHERE id = ?', [req.params.id], () => res.json({ ok: true }));
  });
});

// ── Scan manual folder ─────────────────────────────────────────
app.post('/api/albums/:id/scan', requireAuth, async (req, res) => {
  const { folder } = req.body;
  if (!folder) return res.status(400).json({ error: 'Ruta de carpeta requerida' });

  const absFolder = path.isAbsolute(folder) ? folder : path.join(UPLOADS_DIR, folder);
  if (!fs.existsSync(absFolder)) return res.status(404).json({ error: 'Carpeta no encontrada: ' + absFolder });

  const EXTS    = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic'];
  const entries = fs.readdirSync(absFolder).filter(f => EXTS.includes(path.extname(f).toLowerCase()));

  let added = 0;
  for (const fname of entries) {
    const src  = path.join(absFolder, fname);
    const ext  = path.extname(fname).toLowerCase();
    const dest = Date.now() + '-' + Math.random().toString(36).slice(2) + ext;
    fs.copyFileSync(src, path.join(UPLOADS_DIR, dest));

    let takenAt = null;
    try {
      const exif = await exifr.parse(src, { pick: ['DateTimeOriginal', 'CreateDate'] });
      if (exif) takenAt = (exif.DateTimeOriginal || exif.CreateDate)?.toISOString() || null;
    } catch {}

    const thumb = await makeThumbnail(dest);
    await new Promise(r => db.run(
      'INSERT INTO photos (album_id, filename, thumbnail, original_name, size, tags, taken_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [req.params.id, dest, thumb, fname, fs.statSync(src).size, '', takenAt, new Date().toISOString()],
      () => { added++; r(); }
    ));
  }
  res.json({ scanned: entries.length, added });
});

// ── SPA fallback ───────────────────────────────────────────────
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, '0.0.0.0', () => console.log(`🖼  Galería corriendo en http://0.0.0.0:${PORT}`));
