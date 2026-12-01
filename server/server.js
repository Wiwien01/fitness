// ==========================================
// FitnessProgress szerver – egyetlen fájl, külső csomagok nélkül
//   • SQLite adatbázis (node:sqlite, Node 22.13+)
//   • fiókok (scrypt jelszó-hash, munkamenet-token)
//   • felhasználói adatok szinkronja (kv), edzések külön táblában
//   • csoportok (összefésülő szinkron), értesítések, Web Push, edzés-emlékeztetők
//   • a webalkalmazás fájljait is kiszolgálja
// Indítás:  node server/server.js   →   http://localhost:3000
// ==========================================
'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); }
catch (e) {
  console.error('A node:sqlite modul nem érhető el. Node.js 22.13 vagy újabb szükséges (node -v).');
  process.exit(1);
}
const FPMerge = require('../merge.js');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.FP_DATA_DIR || path.join(ROOT, 'data');
const CORS_ORIGIN = process.env.FP_CORS_ORIGIN || '*';
const VAPID_SUBJECT = process.env.FP_VAPID_SUBJECT || 'mailto:admin@example.com';
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- Adatbázis ----------
const db = new DatabaseSync(process.env.FP_DB || path.join(DATA_DIR, 'fitness.db'));
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
const q = {
  userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  userById: db.prepare('SELECT id, email, name FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (email, name, pass_salt, pass_hash, created_at) VALUES (?,?,?,?,?)'),
  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)'),
  sessionUser: db.prepare('SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  kvGet: db.prepare('SELECT value, updated_at FROM kv WHERE user_id = ? AND key = ?'),
  kvSince: db.prepare('SELECT key, value, updated_at FROM kv WHERE user_id = ? AND updated_at > ?'),
  kvUpsert: db.prepare('INSERT INTO kv (user_id, key, value, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'),
  kvDelete: db.prepare('DELETE FROM kv WHERE user_id = ? AND key = ?'),
  workoutUpsert: db.prepare('INSERT INTO workouts (id, user_id, plan_id, name, done_at, duration_s, sets, data) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data'),
  groupById: db.prepare('SELECT * FROM groups WHERE id = ?'),
  groupByCode: db.prepare('SELECT * FROM groups WHERE code = ?'),
  groupUpsert: db.prepare('INSERT INTO groups (id, code, is_public, data, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET code = excluded.code, is_public = excluded.is_public, data = excluded.data, updated_at = excluded.updated_at'),
  gmDeleteAll: db.prepare('DELETE FROM group_members WHERE group_id = ?'),
  gmInsert: db.prepare('INSERT OR IGNORE INTO group_members (group_id, email) VALUES (?,?)'),
  groupsOfEmail: db.prepare('SELECT g.data FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.email = ?'),
  isMember: db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND email = ?'),
  notifInsert: db.prepare('INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, url, created_at) VALUES (?,?,?,?,?,?,?)'),
  notifSince: db.prepare('SELECT id, kind, title, body, url, created_at FROM notifications WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 50'),
  subUpsert: db.prepare('INSERT INTO push_subs (user_id, endpoint, secret, last_seen, created_at) VALUES (?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, secret = excluded.secret'),
  subDelete: db.prepare('DELETE FROM push_subs WHERE endpoint = ?'),
  subsOfUser: db.prepare('SELECT * FROM push_subs WHERE user_id = ?'),
  subById: db.prepare('SELECT * FROM push_subs WHERE id = ?'),
  subSeen: db.prepare('UPDATE push_subs SET last_seen = ? WHERE id = ?'),
  reminderRows: db.prepare("SELECT kv.user_id AS user_id, kv.value AS value, u.email AS email FROM kv JOIN users u ON u.id = kv.user_id WHERE kv.key LIKE 'reminders\\_%' ESCAPE '\\'"),
  reminderLogInsert: db.prepare('INSERT OR IGNORE INTO reminder_log (user_id, day) VALUES (?,?)')
};
const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

// ---------- Segédek ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const hashPassword = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const validEmail = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
const KEY_RE = /^[A-Za-z0-9_@.+\-]{1,200}$/;
const SYNC_PREFIX = /^(calories|calorieTarget|macroTargets|customRecipes|water|profile|profileSettings|weightHistory|workoutHistory|workoutWeights|userGroup|notifPrefs|reminders|appearance)_/;
const SYNC_EXACT = new Set(['customWorkoutPlans', 'lastWorkoutPlan']);
const keyAllowed = (k) => KEY_RE.test(k) && (SYNC_EXACT.has(k) || SYNC_PREFIX.test(k));

const json = (res, status, body, extra = {}) => {
  const s = JSON.stringify(body);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, corsHeaders(), extra));
  res.end(s);
};
const corsHeaders = () => ({
  'Access-Control-Allow-Origin': CORS_ORIGIN,
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
});
const readBody = (req, limit = 2 * 1024 * 1024) => new Promise((resolve, reject) => {
  let size = 0; const chunks = [];
  req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => {
    if (!chunks.length) return resolve({});
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
    catch (e) { reject(Object.assign(new Error('bad json'), { status: 400 })); }
  });
  req.on('error', reject);
});
const authUser = (req) => {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(h);
  if (!m) return null;
  return q.sessionUser.get(sha256(m[1]), Date.now()) || null;
};
const newSession = (userId) => {
  const token = b64url(crypto.randomBytes(32));
  const now = Date.now();
  q.insertSession.run(sha256(token), userId, now, now + 60 * 86400000);
  return token;
};

// Egyszerű sebességkorlát a bejelentkezésre (IP-nként percenként 15 próba)
const attempts = new Map();
const rateLimited = (ip) => {
  const now = Date.now();
  const rec = (attempts.get(ip) || []).filter(t => now - t < 60000);
  rec.push(now); attempts.set(ip, rec);
  return rec.length > 15;
};

// ---------- VAPID / Web Push (üres tartalmú push + a szolgáltató lekéri a tartalmat) ----------
const vapidFile = path.join(DATA_DIR, 'vapid.json');
let vapid;
try { vapid = JSON.parse(fs.readFileSync(vapidFile, 'utf8')); }
catch (e) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  vapid = {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicKey: b64url(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]))
  };
  fs.writeFileSync(vapidFile, JSON.stringify(vapid), { mode: 0o600 });
}
const vapidKey = crypto.createPrivateKey(vapid.privatePem);
const vapidAuth = (audience) => {
  const head = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64url(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_SUBJECT }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: vapidKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64url(sig)}, k=${vapid.publicKey}`;
};
const pushTo = (sub) => {
  try {
    const u = new URL(sub.endpoint);
    const req = https.request({
      method: 'POST', hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search,
      headers: { Authorization: vapidAuth(u.origin), TTL: '3600', Urgency: 'normal', 'Content-Length': '0' }, timeout: 10000
    }, (r) => {
      r.resume();
      if (r.statusCode === 404 || r.statusCode === 410) q.subDelete.run(sub.endpoint);
    });
    req.on('error', () => { /* a push nem kritikus */ });
    req.on('timeout', () => req.destroy());
    req.end();
  } catch (e) { /* hibás endpoint */ }
};

// ---------- Értesítések ----------
const addNotification = (userId, n) => {
  const created = Date.parse(n.ts) || Date.now();
  const r = q.notifInsert.run(String(n.id), userId, n.kind, String(n.title).slice(0, 200), String(n.body || '').slice(0, 400), n.url || null, created);
  if (r.changes) q.subsOfUser.all(userId).forEach(pushTo);
  return r.changes > 0;
};
const notifyGroupChanges = (oldG, newG) => {
  FPMerge.groupNotifications(oldG, newG).forEach(n => {
    const u = q.userByEmail.get(n.to);
    if (u) addNotification(u.id, n);
  });
};

// ---------- Csoportok ----------
const loadGroup = (row) => (row ? JSON.parse(row.data) : null);
const persistGroup = (g) => {
  // A kód egyedi legyen: ütközésnél új kódot kap
  let code = String(g.code || '').toUpperCase();
  const clash = q.groupByCode.get(code);
  if (!code || (clash && clash.id !== g.id)) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    do { code = Array.from({ length: 6 }, () => chars[crypto.randomInt(chars.length)]).join(''); } while (q.groupByCode.get(code));
  }
  g.code = code;
  tx(() => {
    q.groupUpsert.run(g.id, g.code, g.public ? 1 : 0, JSON.stringify(g), Date.now());
    q.gmDeleteAll.run(g.id);
    (g.members || []).filter(m => !m.demo).forEach(m => q.gmInsert.run(g.id, m.email));
  });
  return g;
};
const sanitizeGroup = (g) => {
  if (!g || typeof g !== 'object' || typeof g.id !== 'string' || !/^[A-Za-z0-9_-]{3,64}$/.test(g.id)) return null;
  g.name = String(g.name || 'Csoport').slice(0, 80);
  g.desc = String(g.desc || '').slice(0, 400);
  g.members = Array.isArray(g.members) ? g.members.slice(0, 200) : [];
  g.messages = Array.isArray(g.messages) ? g.messages.slice(-300) : [];
  g.cheers = Array.isArray(g.cheers) ? g.cheers.slice(-500) : [];
  return g;
};

// ---------- Emlékeztetők (percenként) ----------
const pad2 = (n) => String(n).padStart(2, '0');
const runReminders = () => {
  let rows = [];
  try { rows = q.reminderRows.all(); } catch (e) { return; }
  rows.forEach(r => {
    try {
      const cfg = JSON.parse(r.value);
      if (!cfg || !cfg.enabled || !/^\d{2}:\d{2}$/.test(cfg.time || '')) return;
      const tz = Number(cfg.tz) || 0;                               // Date.getTimezoneOffset()
      const local = new Date(Date.now() - tz * 60000);
      const dow = (local.getUTCDay() + 6) % 7;
      if (!Array.isArray(cfg.days) || !cfg.days.includes(dow)) return;
      const name = Array.isArray(cfg.names) ? cfg.names[dow] : null;
      if (!name) return;                                            // pihenőnap
      const [hh, mm] = cfg.time.split(':').map(Number);
      const diff = local.getUTCHours() * 60 + local.getUTCMinutes() - (hh * 60 + mm);
      if (diff < 0 || diff > 15) return;
      const day = `${local.getUTCFullYear()}-${pad2(local.getUTCMonth() + 1)}-${pad2(local.getUTCDate())}`;
      // Ha ma már edzett, nem zavarjuk
      const h = q.kvGet.get(r.user_id, `workoutHistory_${r.email}`);
      if (h) {
        const list = JSON.parse(h.value);
        const trainedToday = Array.isArray(list) && list.some(w => {
          const t = Date.parse(w.date || w.completedAt);
          if (!Number.isFinite(t)) return false;
          const l = new Date(t - tz * 60000);
          return `${l.getUTCFullYear()}-${pad2(l.getUTCMonth() + 1)}-${pad2(l.getUTCDate())}` === day;
        });
        if (trainedToday) { q.reminderLogInsert.run(r.user_id, day); return; }
      }
      if (q.reminderLogInsert.run(r.user_id, day).changes === 0) return;
      addNotification(r.user_id, {
        id: `rem_${day}`, kind: 'reminder', title: 'Edzésidő',
        body: `Ma: ${name}${cfg.planTitle ? ' · ' + cfg.planTitle : ''}. Indítsd el, és végigvezetünk!`,
        url: 'workout.html'
      });
    } catch (e) { /* hibás beállítás – kihagyjuk */ }
  });
};
setInterval(runReminders, 60000).unref();

// ---------- API ----------
const routes = [];
const route = (method, pattern, handler, opts = {}) => routes.push({ method, re: new RegExp('^' + pattern + '$'), handler, auth: opts.auth !== false });

route('GET', '/api/health', async (req, res) => json(res, 200, { ok: true, time: Date.now(), push: true }), { auth: false });

route('POST', '/api/register', async (req, res, ctx) => {
  if (rateLimited(ctx.ip)) return json(res, 429, { error: 'Túl sok próbálkozás, várj egy percet.' });
  const b = await readBody(req);
  const email = String(b.email || '').trim().toLowerCase();
  const name = String(b.name || '').trim().slice(0, 80);
  const password = String(b.password || '');
  if (!name || !validEmail(email)) return json(res, 400, { error: 'Érvénytelen név vagy e-mail cím.' });
  if (password.length < 4) return json(res, 400, { error: 'A jelszó legalább 4 karakter legyen.' });
  if (q.userByEmail.get(email)) return json(res, 409, { error: 'Ezzel az e-mail címmel már regisztráltak!' });
  const salt = crypto.randomBytes(16).toString('hex');
  const r = q.insertUser.run(email, name, salt, hashPassword(password, salt), Date.now());
  json(res, 201, { token: newSession(Number(r.lastInsertRowid)), user: { name, email } });
}, { auth: false });

route('POST', '/api/login', async (req, res, ctx) => {
  if (rateLimited(ctx.ip)) return json(res, 429, { error: 'Túl sok próbálkozás, várj egy percet.' });
  const b = await readBody(req);
  const u = q.userByEmail.get(String(b.email || '').trim().toLowerCase());
  const ok = u && crypto.timingSafeEqual(Buffer.from(hashPassword(String(b.password || ''), u.pass_salt), 'hex'), Buffer.from(u.pass_hash, 'hex'));
  if (!ok) return json(res, 401, { error: 'Helytelen e-mail cím vagy jelszó!' });
  json(res, 200, { token: newSession(u.id), user: { name: u.name, email: u.email } });
}, { auth: false });

route('POST', '/api/logout', async (req, res) => {
  const m = /^Bearer\s+(\S+)$/.exec(req.headers.authorization || '');
  if (m) q.deleteSession.run(sha256(m[1]));
  json(res, 200, { ok: true });
}, { auth: false });

route('GET', '/api/me', async (req, res, ctx) => json(res, 200, { user: { name: ctx.user.name, email: ctx.user.email } }));

// --- Felhasználói adatok ---
route('GET', '/api/kv', async (req, res, ctx) => {
  const since = Number(ctx.url.searchParams.get('since')) || 0;
  const items = q.kvSince.all(ctx.user.id, since).map(r => ({ key: r.key, value: r.value, updatedAt: r.updated_at }));
  json(res, 200, { now: Date.now(), items });
});

route('PUT', '/api/kv', async (req, res, ctx) => {
  const b = await readBody(req);
  const items = Array.isArray(b.items) ? b.items.slice(0, 200) : [];
  const results = [];
  items.forEach(it => {
    if (!it || !keyAllowed(it.key)) return results.push({ key: it && it.key, accepted: false, reason: 'key' });
    const at = Number(it.updatedAt) || Date.now();
    const cur = q.kvGet.get(ctx.user.id, it.key);
    if (cur && cur.updated_at > at && !it.key.startsWith('workoutHistory_')) {
      return results.push({ key: it.key, accepted: false, value: cur.value, updatedAt: cur.updated_at });
    }
    if (it.value === null || it.value === undefined) {
      q.kvDelete.run(ctx.user.id, it.key);
      return results.push({ key: it.key, accepted: true, deleted: true });
    }
    let value = String(it.value);
    if (value.length > 1024 * 1024) return results.push({ key: it.key, accepted: false, reason: 'size' });

    // Az edzéselőzmény csak nő: azonosító szerint egyesítjük, és külön táblába is mentjük
    if (it.key.startsWith('workoutHistory_')) {
      try {
        const mine = JSON.parse(value) || [];
        const theirs = cur ? (JSON.parse(cur.value) || []) : [];
        const map = new Map();
        [].concat(theirs, mine).forEach(w => { if (w && w.id) map.set(w.id, w); });
        const merged = [...map.values()].sort((x, y) => (Date.parse(x.date) || 0) - (Date.parse(y.date) || 0));
        value = JSON.stringify(merged);
        merged.forEach(w => {
          q.workoutUpsert.run(String(w.id), ctx.user.id, w.planId ? String(w.planId) : null, String(w.name || ''), Date.parse(w.date) || at,
            Number(w.durationSec) || 0, Number(w.sets) || 0, JSON.stringify(w));
        });
      } catch (e) { /* hibás JSON esetén simán mentjük */ }
    }
    q.kvUpsert.run(ctx.user.id, it.key, value, at);
    results.push({ key: it.key, accepted: true, value, updatedAt: at });
  });
  json(res, 200, { now: Date.now(), results });
});

// --- Csoportok ---
route('GET', '/api/groups/mine', async (req, res, ctx) => {
  json(res, 200, { groups: q.groupsOfEmail.all(ctx.user.email).map(r => JSON.parse(r.data)) });
});

route('POST', '/api/groups/sync', async (req, res, ctx) => {
  const b = await readBody(req);
  const incoming = sanitizeGroup(b.group);
  if (!incoming) return json(res, 400, { error: 'Érvénytelen csoport.' });
  const existing = loadGroup(q.groupById.get(incoming.id));
  if (existing && !q.isMember.get(incoming.id, ctx.user.email)) return json(res, 403, { error: 'Nem vagy tagja ennek a csoportnak.' });
  if (!existing && !incoming.members.some(m => m.email === ctx.user.email)) return json(res, 403, { error: 'Nem vagy tagja ennek a csoportnak.' });
  const merged = FPMerge.mergeGroup(existing, incoming);
  if (!merged.members.some(m => m.email === ctx.user.email)) {
    // Kilépett: a változtatást elfogadjuk (kilépési sírkő), de a csoportot már nem adjuk vissza
    persistGroup(merged);
    return json(res, 200, { left: true });
  }
  persistGroup(merged);
  notifyGroupChanges(existing, merged);
  json(res, 200, { group: merged });
});

route('POST', '/api/groups/join', async (req, res, ctx) => {
  const b = await readBody(req);
  const code = String(b.code || '').trim().toUpperCase();
  let row = q.groupByCode.get(code);
  let g = loadGroup(row);
  if (!g) {
    // Nyilvános (előre definiált) csoport első csatlakozója hozza létre a szerveren
    const seed = sanitizeGroup(b.seed);
    if (seed && seed.public && /^pub_/.test(seed.id) && String(seed.code).toUpperCase() === code) g = seed;
    else return json(res, 404, { error: 'Ilyen meghívókódú csoportot nem találtunk.' });
  }
  const now = new Date().toISOString();
  const join = {
    members: [{ name: ctx.user.name, email: ctx.user.email, role: 'member', joinedAt: now }],
    messages: [{ system: true, kind: 'join', author: 'Rendszer', actor: ctx.user.email, actorName: ctx.user.name, text: `👋 ${ctx.user.name} csatlakozott a csoporthoz.`, ts: now }]
  };
  const merged = FPMerge.mergeGroup(g, Object.assign({}, g, { metaTs: g.metaTs }, join));
  // a saját tagságot biztosan hozzáadjuk, még ha korábban kilépett is
  if (!merged.members.some(m => m.email === ctx.user.email)) merged.members.push(join.members[0]);
  persistGroup(merged);
  notifyGroupChanges(row ? g : null, merged);
  json(res, 200, { group: merged });
});

// --- Értesítések ---
route('GET', '/api/notifications', async (req, res, ctx) => {
  const since = Number(ctx.url.searchParams.get('since')) || 0;
  json(res, 200, { now: Date.now(), items: q.notifSince.all(ctx.user.id, since).map(r => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, url: r.url, ts: new Date(r.created_at).toISOString() })) });
});

// --- Push ---
route('GET', '/api/push/key', async (req, res) => json(res, 200, { publicKey: vapid.publicKey }), { auth: false });

route('POST', '/api/push/subscribe', async (req, res, ctx) => {
  const b = await readBody(req);
  if (typeof b.endpoint !== 'string' || !/^https:\/\//.test(b.endpoint) || typeof b.secret !== 'string' || b.secret.length < 16) return json(res, 400, { error: 'Érvénytelen feliratkozás.' });
  q.subUpsert.run(ctx.user.id, b.endpoint, b.secret, Date.now(), Date.now());
  const sub = db.prepare('SELECT id FROM push_subs WHERE endpoint = ?').get(b.endpoint);
  json(res, 200, { ok: true, id: sub.id });
});

route('POST', '/api/push/unsubscribe', async (req, res) => {
  const b = await readBody(req);
  if (b.endpoint) q.subDelete.run(String(b.endpoint));
  json(res, 200, { ok: true });
});

// A service worker ezt kérdezi le, ha üres push érkezett (a titkos kulcs azonosítja az eszközt)
route('GET', '/api/push/pending', async (req, res, ctx) => {
  const sub = q.subById.get(Number(ctx.url.searchParams.get('sub')) || 0);
  const secret = ctx.url.searchParams.get('secret') || '';
  if (!sub || sub.secret.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(sub.secret), Buffer.from(secret))) return json(res, 403, { error: 'forbidden' });
  const items = q.notifSince.all(sub.user_id, sub.last_seen);
  q.subSeen.run(Date.now(), sub.id);
  json(res, 200, { items: items.reverse().map(r => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, url: r.url })) });
}, { auth: false });

route('POST', '/api/push/test', async (req, res, ctx) => {
  addNotification(ctx.user.id, { id: 'test_' + Date.now(), kind: 'system', title: 'Értesítés teszt', body: 'Működik! Így fogsz értesülni a csoportról és az edzésekről.', url: 'index.html' });
  json(res, 200, { ok: true });
});

// ---------- Statikus fájlok ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8'
};
const serveStatic = (req, res, pathname) => {
  if (pathname === '/') { res.writeHead(302, { Location: '/login.html' }); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(pathname).replace(/^\/+/, ''); } catch (e) { res.writeHead(400); return res.end(); }
  const file = path.resolve(ROOT, rel);
  const inside = file.startsWith(ROOT + path.sep);
  const top = rel.split('/')[0].toLowerCase();
  const ext = path.extname(file).toLowerCase();
  const blocked = !inside || top === 'server' || top === 'data' || top === 'node_modules' || rel.split('/').some(p => p.startsWith('.')) || !MIME[ext];
  if (blocked) { res.writeHead(404); return res.end('Nem található'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Nem található'); }
    res.writeHead(200, { 'Content-Type': MIME[ext], 'Cache-Control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300' });
    res.end(buf);
  });
};

// ---------- Szerver ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const ip = req.socket.remoteAddress || '';
  try {
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return serveStatic(req, res, url.pathname);
    }
    if (req.method === 'OPTIONS') { res.writeHead(204, corsHeaders()); return res.end(); }
    const r = routes.find(x => x.method === req.method && x.re.test(url.pathname));
    if (!r) return json(res, 404, { error: 'Nincs ilyen végpont.' });
    const ctx = { url, ip, user: null };
    if (r.auth) {
      ctx.user = authUser(req);
      if (!ctx.user) return json(res, 401, { error: 'Jelentkezz be újra.' });
    }
    await r.handler(req, res, ctx);
  } catch (e) {
    if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Szerverhiba.' });
    if (!e.status) console.error(e);
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`FitnessProgress fut: http://localhost:${PORT}  (adatbázis: ${path.relative(process.cwd(), process.env.FP_DB || path.join(DATA_DIR, 'fitness.db'))})`));
}
module.exports = { server, db, runReminders };
