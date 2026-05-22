'use strict';

// ── State ──────────────────────────────────────────────────────
let currentAlbumId  = null;
let lbPhotos        = [];
let lbIndex         = 0;
let pendingFiles    = [];
let scanFolderPath  = null;
let _previewURLs    = []; // FIX #9: rastrear object URLs para revocarlos

// ── API helpers ────────────────────────────────────────────────
async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) {
    opts.body = body;
  } else if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res  = await fetch(url, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Error del servidor');
  return json;
}

// ── Auth ───────────────────────────────────────────────────────
async function init() {
  const { authenticated } = await api('GET', '/api/auth/status');
  if (authenticated) showApp();
}

async function doLogin() {
  const pass = document.getElementById('login-pass').value;
  const err  = document.getElementById('login-error');
  err.classList.add('hidden');
  try {
    await api('POST', '/api/auth/login', { password: pass });
    showApp();
  } catch(e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
    document.getElementById('login-pass').value = '';
    document.getElementById('login-pass').focus();
  }
}

async function doLogout() {
  await api('POST', '/api/auth/logout');
  location.reload();
}

function showApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  loadHome();
}

// ── Views ──────────────────────────────────────────────────────
function showView(v) {
  ['home','create','album','settings'].forEach(x => {
    const el = document.getElementById('view-' + x);
    el.classList.add('hidden');
    el.classList.remove('fade-in');
  });
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('nav-active'));
  const target = document.getElementById('view-' + v);
  target.classList.remove('hidden');
  requestAnimationFrame(() => target.classList.add('fade-in'));
  const nav = document.getElementById('nav-' + v);
  if (nav) nav.classList.add('nav-active');
  closeSidebar();

  if (v === 'home')     loadHome();
  if (v === 'create')   resetCreate();
  if (v === 'settings') loadSettings();
}

// ── Home ───────────────────────────────────────────────────────
async function loadHome() {
  const albums = await api('GET', '/api/albums');
  const grid   = document.getElementById('albums-grid');
  const empty  = document.getElementById('empty-home');
  grid.innerHTML = '';

  updateStats(albums);
  renderSidebar(albums);

  if (!albums.length) { empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');

  albums.forEach(a => {
    const cover = a.cover ? `/uploads/${a.cover}` : null;
    const card  = document.createElement('div');
    card.className = 'album-card bg-white rounded-2xl overflow-hidden border border-cream-200 shadow-sm cursor-pointer hover:shadow-md hover:-translate-y-0.5 transition-all';
    card.onclick = () => openAlbum(a.id);
    card.innerHTML = `
      <div class="relative h-44 bg-cream-100 overflow-hidden">
        ${cover
          ? `<img src="${cover}" class="w-full h-full object-cover" loading="lazy" />`
          : `<div class="w-full h-full flex items-center justify-center"><svg class="w-12 h-12 text-cream-200" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg></div>`}
        <div class="card-overlay absolute inset-0 bg-warm-800/60 flex items-center justify-center opacity-0">
          <span class="text-white text-sm font-medium">Ver álbum</span>
        </div>
        ${a.photo_count ? `<div class="absolute bottom-2 right-2 bg-black/50 text-white text-xs px-2 py-0.5 rounded-full">${a.photo_count} foto${a.photo_count !== 1 ? 's' : ''}</div>` : ''}
      </div>
      <div class="p-4">
        <h3 class="font-display font-semibold text-warm-800 truncate">${esc(a.name)}</h3>
        ${a.description ? `<p class="text-stone-400 text-xs mt-1 truncate">${esc(a.description)}</p>` : ''}
        ${renderTagPills(a.tags, true)}
        <p class="text-stone-300 text-xs mt-2">${fmtDate(a.created_at)}</p>
      </div>`;
    grid.appendChild(card);
  });
}

// FIX #15: cachear albums para no repetir llamada en settings
let _cachedAlbums = null;

function updateStats(albums) {
  _cachedAlbums = albums;
  const total = albums.reduce((s,a) => s + (a.photo_count || 0), 0);
  document.getElementById('stat-photos').textContent = total;
  document.getElementById('stat-albums').textContent = albums.length;
  document.getElementById('info-albums').textContent = albums.length;
  document.getElementById('info-photos').textContent = total;
}

function renderSidebar(albums) {
  const c = document.getElementById('sidebar-albums');
  c.innerHTML = '';
  albums.forEach(a => {
    const b = document.createElement('button');
    b.className = 'w-full text-left px-3 py-2 rounded-xl text-amber-200 hover:bg-white/10 transition-colors text-sm truncate';
    b.textContent = a.name;
    b.onclick = () => openAlbum(a.id);
    c.appendChild(b);
  });
}

// ── Album detail ───────────────────────────────────────────────
async function openAlbum(id) {
  currentAlbumId = id;
  const album = await api('GET', `/api/albums/${id}`);
  document.getElementById('detail-title').textContent = album.name;
  document.getElementById('detail-desc').textContent  = album.description || '';
  document.getElementById('detail-meta').textContent  =
    `${album.photos.length} foto${album.photos.length !== 1 ? 's' : ''} · Creado ${fmtDate(album.created_at)}`;

  const tagsEl = document.getElementById('detail-tags');
  tagsEl.innerHTML = renderTagPills(album.tags);

  renderPhotos(album.photos);
  showView('album');
}

function renderPhotos(photos) {
  const grid  = document.getElementById('album-photos');
  const empty = document.getElementById('album-empty');
  grid.innerHTML = '';
  lbPhotos = photos; // FIX #4: se actualiza siempre al renderizar

  if (!photos.length) { empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');

  photos.forEach((p, i) => {
    const div = document.createElement('div');
    div.className = 'photo-item relative group cursor-pointer overflow-hidden rounded-xl';
    div.onclick   = () => openLightbox(i);
    div.innerHTML = `
      <img src="/uploads/${p.thumbnail || p.filename}" data-full="/uploads/${p.filename}"
        class="w-full rounded-xl object-cover group-hover:scale-105 transition-transform duration-300" loading="lazy" />
      <div class="absolute inset-0 rounded-xl bg-black/0 group-hover:bg-black/30 transition-all"></div>
      <div class="absolute bottom-0 left-0 right-0 p-2 opacity-0 group-hover:opacity-100 transition-opacity flex justify-between items-end">
        ${p.taken_at ? `<span class="text-white/70 text-xs bg-black/40 px-1.5 py-0.5 rounded">${fmtDate(p.taken_at, true)}</span>` : '<span></span>'}
        <button onclick="deletePhoto(event,${p.id})" class="bg-red-500/90 text-white p-1.5 rounded-lg hover:bg-red-600 transition-colors">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
        </button>
      </div>`;
    grid.appendChild(div);
  });
}

// FIX #3: try/catch en deletePhoto y deleteAlbum
async function deletePhoto(e, id) {
  e.stopPropagation();
  if (!confirm('¿Eliminar esta foto?')) return;
  try {
    await api('DELETE', `/api/photos/${id}`);
    showToast('Foto eliminada');
    openAlbum(currentAlbumId);
  } catch(err) {
    showToast('Error al eliminar: ' + err.message);
  }
}

async function deleteAlbum() {
  const name = document.getElementById('detail-title').textContent;
  if (!confirm(`¿Eliminar el álbum "${name}"? Esta acción no se puede deshacer.`)) return;
  try {
    await api('DELETE', `/api/albums/${currentAlbumId}`);
    showToast('Álbum eliminado');
    _cachedAlbums = null;
    showView('home');
  } catch(err) {
    showToast('Error al eliminar: ' + err.message);
  }
}

// ── Upload photos ──────────────────────────────────────────────
async function uploadPhotosToAlbum(input) {
  const files = Array.from(input.files);
  if (!files.length) return;

  const prog    = document.getElementById('detail-upload-progress');
  const bar     = document.getElementById('detail-upload-bar');
  const pct     = document.getElementById('detail-upload-pct');
  const CHUNK   = 5;
  let uploaded  = 0;

  prog.classList.remove('hidden');

  for (let i = 0; i < files.length; i += CHUNK) {
    const fd = new FormData();
    files.slice(i, i + CHUNK).forEach(f => fd.append('photos', f));
    try {
      await api('POST', `/api/albums/${currentAlbumId}/photos`, fd);
    } catch(err) {
      showToast('Error subiendo fotos: ' + err.message);
    }
    // FIX #8: actualizar barra DESPUÉS de recibir respuesta del servidor
    uploaded = Math.min(i + CHUNK, files.length);
    const p = Math.round((uploaded / files.length) * 100);
    bar.style.width = p + '%';
    pct.textContent = p + '%';
  }

  prog.classList.add('hidden');
  bar.style.width = '0%';
  input.value = '';
  showToast(`${files.length} foto${files.length !== 1 ? 's' : ''} añadida${files.length !== 1 ? 's' : ''}`);
  openAlbum(currentAlbumId);
}

// ── Create album ───────────────────────────────────────────────
function resetCreate() {
  ['c-name','c-desc','c-tags','c-folder'].forEach(id => { const el = document.getElementById(id); if(el) el.value=''; });
  document.getElementById('preview-section').classList.add('hidden');
  document.getElementById('preview-grid').innerHTML = '';
  document.getElementById('upload-progress').classList.add('hidden');
  document.getElementById('scan-folder-note').classList.add('hidden');
  document.getElementById('file-input').value = '';
  // FIX #9: revocar URLs al resetear
  _previewURLs.forEach(u => URL.revokeObjectURL(u));
  _previewURLs = [];
  pendingFiles = [];
  scanFolderPath = null;
}

function handleFileSelect(input) {
  Array.from(input.files).forEach(f => pendingFiles.push(f));
  renderPreviews();
}

function renderPreviews() {
  // FIX #9: revocar URLs anteriores antes de crear las nuevas
  _previewURLs.forEach(u => URL.revokeObjectURL(u));
  _previewURLs = [];

  const grid = document.getElementById('preview-grid');
  const sec  = document.getElementById('preview-section');
  const cnt  = document.getElementById('preview-count');
  grid.innerHTML = '';
  if (!pendingFiles.length) { sec.classList.add('hidden'); return; }
  sec.classList.remove('hidden');
  cnt.textContent = pendingFiles.length;
  pendingFiles.forEach((f, i) => {
    const url = URL.createObjectURL(f);
    _previewURLs.push(url); // registrar para revocación posterior
    const d   = document.createElement('div');
    d.className = 'relative group aspect-square overflow-hidden rounded-lg bg-cream-100';
    d.innerHTML = `
      <img src="${url}" class="w-full h-full object-cover rounded-lg" />
      <button onclick="removePending(${i})" class="absolute top-1 right-1 bg-red-500 text-white w-5 h-5 rounded-full text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">×</button>`;
    grid.appendChild(d);
  });
}

function removePending(i) { pendingFiles.splice(i,1); renderPreviews(); }
function clearPreviews()  {
  pendingFiles=[];
  renderPreviews();
  document.getElementById('file-input').value='';
}

function setScanFolder() {
  const val = document.getElementById('c-folder').value.trim();
  if (!val) return;
  scanFolderPath = val;
  const note = document.getElementById('scan-folder-note');
  note.textContent = '📁 Se importará: ' + val;
  note.classList.remove('hidden');
}

async function createAlbum() {
  const name = document.getElementById('c-name').value.trim();
  if (!name) { showToast('El nombre es obligatorio'); document.getElementById('c-name').focus(); return; }

  const btn = document.getElementById('btn-create');
  btn.disabled = true;
  btn.textContent = 'Creando…';

  try {
    const album = await api('POST', '/api/albums', {
      name, description: document.getElementById('c-desc').value.trim(),
      tags: document.getElementById('c-tags').value.trim()
    });

    // Upload files
    if (pendingFiles.length) {
      const prog = document.getElementById('upload-progress');
      const bar  = document.getElementById('upload-bar');
      const pct  = document.getElementById('upload-pct');
      const CHUNK = 5;
      prog.classList.remove('hidden');
      for (let i = 0; i < pendingFiles.length; i += CHUNK) {
        const fd = new FormData();
        pendingFiles.slice(i, i + CHUNK).forEach(f => fd.append('photos', f));
        await api('POST', `/api/albums/${album.id}/photos`, fd);
        // FIX #8: barra actualizada tras respuesta del servidor
        const p = Math.round((Math.min(i + CHUNK, pendingFiles.length) / pendingFiles.length) * 100);
        bar.style.width = p + '%';
        pct.textContent = p + '%';
      }
      prog.classList.add('hidden');
    }

    // Scan folder
    if (scanFolderPath) {
      await api('POST', `/api/albums/${album.id}/scan`, { folder: scanFolderPath });
    }

    _cachedAlbums = null;
    showToast(`Álbum "${name}" creado`);
    openAlbum(album.id);
  } catch(e) {
    showToast(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Crear álbum';
  }
}

// ── Edit album ─────────────────────────────────────────────────
async function openEditAlbum() {
  const album = await api('GET', `/api/albums/${currentAlbumId}`);
  document.getElementById('e-name').value = album.name;
  document.getElementById('e-desc').value = album.description || '';
  document.getElementById('e-tags').value = album.tags || '';
  document.getElementById('edit-modal').classList.remove('hidden');
}

function closeEditModal() { document.getElementById('edit-modal').classList.add('hidden'); }

async function saveEditAlbum() {
  const name = document.getElementById('e-name').value.trim();
  if (!name) { showToast('El nombre es obligatorio'); return; }
  try {
    await api('PUT', `/api/albums/${currentAlbumId}`, {
      name,
      description: document.getElementById('e-desc').value.trim(),
      tags: document.getElementById('e-tags').value.trim()
    });
    closeEditModal();
    _cachedAlbums = null;
    showToast('Álbum actualizado');
    openAlbum(currentAlbumId);
  } catch(e) {
    showToast('Error al guardar: ' + e.message);
  }
}

// ── Scan modal ─────────────────────────────────────────────────
function openScanModal()  { document.getElementById('scan-modal').classList.remove('hidden'); }
function closeScanModal() { document.getElementById('scan-modal').classList.add('hidden'); document.getElementById('scan-error').classList.add('hidden'); }

async function doScan() {
  const folder = document.getElementById('scan-path').value.trim();
  const err    = document.getElementById('scan-error');
  if (!folder) { err.textContent='Introduce una ruta'; err.classList.remove('hidden'); return; }
  err.classList.add('hidden');
  try {
    const res = await api('POST', `/api/albums/${currentAlbumId}/scan`, { folder });
    closeScanModal();
    showToast(`${res.added} fotos importadas`);
    openAlbum(currentAlbumId);
  } catch(e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  }
}

// ── Lightbox ───────────────────────────────────────────────────
function openLightbox(i) {
  lbIndex = i;
  document.getElementById('lightbox').classList.remove('hidden');
  document.getElementById('lightbox').classList.add('flex');
  lbUpdate();
}

function lbUpdate() {
  const p = lbPhotos[lbIndex];
  if (!p) return;
  document.getElementById('lb-img').src      = `/uploads/${p.filename}`;
  document.getElementById('lb-counter').textContent = `${lbIndex + 1} / ${lbPhotos.length}`;
  document.getElementById('lb-name').textContent    = p.original_name || '';
  document.getElementById('lb-date').textContent    = p.taken_at ? fmtDate(p.taken_at, true) : '';
  document.getElementById('lb-tags').innerHTML      = renderTagPills(p.tags);
}

function closeLightbox() {
  document.getElementById('lightbox').classList.add('hidden');
  document.getElementById('lightbox').classList.remove('flex');
}

function lbPrev(e) { e.stopPropagation(); lbIndex = (lbIndex - 1 + lbPhotos.length) % lbPhotos.length; lbUpdate(); }
function lbNext(e) { e.stopPropagation(); lbIndex = (lbIndex + 1) % lbPhotos.length; lbUpdate(); }

document.addEventListener('keydown', e => {
  if (document.getElementById('lightbox').classList.contains('hidden')) return;
  if (e.key === 'ArrowLeft')  { lbIndex = (lbIndex - 1 + lbPhotos.length) % lbPhotos.length; lbUpdate(); }
  if (e.key === 'ArrowRight') { lbIndex = (lbIndex + 1) % lbPhotos.length; lbUpdate(); }
  if (e.key === 'Escape') closeLightbox();
});

// ── Settings (FIX #15: usar caché si disponible) ──────────────
async function loadSettings() {
  let albums = _cachedAlbums;
  if (!albums) {
    albums = await api('GET', '/api/albums');
    _cachedAlbums = albums;
  }
  const total = albums.reduce((s,a) => s + (a.photo_count || 0), 0);
  document.getElementById('info-albums').textContent = albums.length;
  document.getElementById('info-photos').textContent = total;
}

async function changePassword() {
  const current  = document.getElementById('s-current').value;
  const next     = document.getElementById('s-new').value;
  const confirm  = document.getElementById('s-confirm').value;
  const err      = document.getElementById('s-error');
  err.classList.add('hidden');
  if (next !== confirm) { err.textContent = 'Las contraseñas no coinciden'; err.classList.remove('hidden'); return; }
  if (next.length < 4)  { err.textContent = 'Mínimo 4 caracteres'; err.classList.remove('hidden'); return; }
  try {
    await api('POST', '/api/auth/change-password', { current, next });
    ['s-current','s-new','s-confirm'].forEach(id => document.getElementById(id).value = '');
    showToast('Contraseña cambiada correctamente');
  } catch(e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  }
}

// ── Drag & Drop on create ──────────────────────────────────────
const dz = document.getElementById('drop-zone');
if (dz) {
  dz.addEventListener('dragover',  e => { e.preventDefault(); dz.classList.add('drag-active'); });
  dz.addEventListener('dragleave', ()  => dz.classList.remove('drag-active'));
  dz.addEventListener('drop', e => {
    e.preventDefault(); dz.classList.remove('drag-active');
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    files.forEach(f => pendingFiles.push(f));
    renderPreviews();
  });
}

// ── Sidebar mobile ─────────────────────────────────────────────
function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('-translate-x-full');
  document.getElementById('sidebar-overlay').classList.toggle('hidden');
}
function closeSidebar() {
  document.getElementById('sidebar').classList.add('-translate-x-full');
  document.getElementById('sidebar-overlay').classList.add('hidden');
}

// ── Toast ──────────────────────────────────────────────────────
let _toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
}

// ── Helpers ────────────────────────────────────────────────────
function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function fmtDate(iso, short = false) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-ES', short
      ? { day:'2-digit', month:'short', year:'numeric' }
      : { day:'numeric', month:'long', year:'numeric' });
  } catch { return iso; }
}

function renderTagPills(tagsStr, compact = false) {
  if (!tagsStr) return '';
  const tags = tagsStr.split(',').map(t => t.trim()).filter(Boolean);
  if (!tags.length) return '';
  const visible = compact ? tags.slice(0,3) : tags;
  const extra   = compact && tags.length > 3 ? `<span class="tag-pill">+${tags.length-3}</span>` : '';
  return `<div class="flex flex-wrap gap-1 mt-1.5">${visible.map(t => `<span class="tag-pill">${esc(t)}</span>`).join('')}${extra}</div>`;
}

// ── Boot ───────────────────────────────────────────────────────
init();
