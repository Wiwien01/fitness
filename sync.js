// ==========================================
// SZINKRON RÉTEG (offline-first)
// Az alkalmazás továbbra is a LocalStorage-ból dolgozik (gyors, offline is megy),
// ez a réteg pedig a háttérben egyezteti a szerver adatbázisával:
//   • fiókok és munkamenet (token)
//   • felhasználói adatok (kalória, profil, edzéselőzmény, tervek, beállítások)
//   • csoportok (összefésülő szinkron – nem vész el üzenet vagy tag)
//   • értesítések lekérése
// Ha a szerver nem érhető el (pl. fájlból nyitod meg), minden ugyanúgy működik – csak helyben.
// ==========================================
(() => {
  'use strict';
  const CFG = window.FP_CONFIG || {};
  const M = window.FPMerge;
  const LS = window.localStorage;
  const rawSet = Storage.prototype.setItem;
  const rawRemove = Storage.prototype.removeItem;

  // ---------- Szerver címe ----------
  const resolveBase = () => {
    const u = (CFG.API_URL || '').trim();
    if (u === 'off') return null;
    if (u) return u.replace(/\/+$/, '');
    return /^https?:$/.test(location.protocol) ? location.origin : null;
  };
  const BASE = resolveBase();

  const SYNC_PREFIX = /^(calories|calorieTarget|macroTargets|customRecipes|water|profile|profileSettings|weightHistory|workoutHistory|workoutWeights|userGroup|notifPrefs|reminders|appearance)_/;
  const SYNC_EXACT = new Set(['customWorkoutPlans', 'lastWorkoutPlan']);
  const isSynced = (k) => SYNC_EXACT.has(k) || SYNC_PREFIX.test(k);

  const getJSON = (k, d) => { try { const v = JSON.parse(LS.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const setRaw = (k, v) => rawSet.call(LS, k, v);
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

  let applying = false;          // a szerverről érkező adat beírása közben nem jelöljük „módosítottnak”
  let online = null;             // null = még nem tudjuk, true/false
  let timer = null;
  let flushTimer = null;
  let busy = false;

  const meta = () => getJSON('fpSyncMeta', {});
  const saveMeta = (m) => setRaw('fpSyncMeta', JSON.stringify(m));
  const outbox = () => new Set(getJSON('fpOutbox', []));
  const saveOutbox = (s) => setRaw('fpOutbox', JSON.stringify([...s]));
  const groupOutbox = () => new Set(getJSON('fpGroupOutbox', []));
  const saveGroupOutbox = (s) => setRaw('fpGroupOutbox', JSON.stringify([...s]));
  const token = () => LS.getItem('fpToken');

  // ---------- HTTP ----------
  const api = async (method, path, body, opts = {}) => {
    if (!BASE) return { ok: false, status: 0, data: {}, offline: true };
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), opts.timeout || 12000);
      const res = await fetch(BASE + path, {
        method, signal: ctrl.signal,
        headers: Object.assign({ 'Content-Type': 'application/json' }, token() && !opts.noAuth ? { Authorization: 'Bearer ' + token() } : {}),
        body: body ? JSON.stringify(body) : undefined, keepalive: !!opts.keepalive
      });
      clearTimeout(t);
      const data = await res.json().catch(() => ({}));
      setOnline(true);
      if (res.status === 401 && !opts.noAuth) { LS.removeItem('fpToken'); emit('fp:auth-lost'); }
      return { ok: res.ok, status: res.status, data };
    } catch (e) {
      setOnline(false);
      return { ok: false, status: 0, data: {}, offline: true };
    }
  };
  const setOnline = (v) => {
    if (online === v) return;
    online = v;
    emit('fp:sync-status', { online: v, mode: mode() });
  };
  const mode = () => (!BASE ? 'local' : online === false ? 'offline' : token() ? 'synced' : 'guest');

  // Elérhető-e a szerver?
  let availablePromise = null;
  const available = () => {
    if (!BASE) return Promise.resolve(false);
    if (!availablePromise) availablePromise = api('GET', '/api/health', null, { noAuth: true, timeout: 4000 }).then(r => r.ok);
    return availablePromise;
  };

  // ---------- LocalStorage figyelése ----------
  const queueKey = (k) => {
    const m = meta(); m[k] = Date.now(); saveMeta(m);
    const o = outbox(); o.add(k); saveOutbox(o);
    scheduleFlush();
  };
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === LS && !applying && isSynced(k)) { queueKey(k); emit('fp:local-change', { key: k }); }
  };
  Storage.prototype.removeItem = function (k) {
    rawRemove.call(this, k);
    if (this === LS && !applying && isSynced(k)) { queueKey(k); emit('fp:local-change', { key: k }); }
  };

  const scheduleFlush = () => {
    if (!BASE || !token()) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 900);
  };

  // ---------- Felhasználói adatok ----------
  const applyRemote = (key, value, updatedAt) => {
    applying = true;
    try {
      if (value === null || value === undefined) rawRemove.call(LS, key);
      else rawSet.call(LS, key, value);
    } finally { applying = false; }
    const m = meta(); m[key] = updatedAt; saveMeta(m);
  };

  const pushKV = async () => {
    const o = outbox();
    if (!o.size) return true;
    const items = [...o].slice(0, 100).map(k => ({ key: k, value: LS.getItem(k), updatedAt: meta()[k] || Date.now() }));
    const r = await api('PUT', '/api/kv', { items });
    if (!r.ok) return false;
    const cur = outbox();
    let changed = false;
    (r.data.results || []).forEach(res => {
      cur.delete(res.key);
      if (res.accepted === false && res.value !== undefined) { applyRemote(res.key, res.value, res.updatedAt); changed = true; }
      else if (res.accepted && res.value !== undefined && res.value !== LS.getItem(res.key)) { applyRemote(res.key, res.value, res.updatedAt); changed = true; }
    });
    // a nem engedélyezett kulcsokat is ki kell venni, különben örökre ott maradnának
    items.forEach(it => cur.delete(it.key));
    saveOutbox(cur);
    if (changed) emit('fp:data-updated');
    return true;
  };

  const pullKV = async () => {
    const since = Number(LS.getItem('fpLastPull')) || 0;
    const r = await api('GET', '/api/kv?since=' + since);
    if (!r.ok) return false;
    const m = meta(); const ob = outbox();
    let changed = false;
    (r.data.items || []).forEach(it => {
      if (ob.has(it.key)) return;                              // a helyi, még nem küldött módosítás erősebb
      if (it.updatedAt > (m[it.key] || 0)) {
        if (LS.getItem(it.key) !== it.value) changed = true;
        applyRemote(it.key, it.value, it.updatedAt);
      }
    });
    setRaw('fpLastPull', String(Math.max(since, ...(r.data.items || []).map(i => i.updatedAt), 0)));
    if (changed) emit('fp:data-updated');
    return changed;
  };

  // Az első szinkronnál a szerveren még nem szereplő helyi adatok feltöltése
  const seedOutbox = () => {
    const m = meta(); const o = outbox();
    for (let i = 0; i < LS.length; i++) {
      const k = LS.key(i);
      if (isSynced(k) && m[k] === undefined) { m[k] = Date.now(); o.add(k); }
    }
    saveMeta(m); saveOutbox(o);
  };

  // ---------- Csoportok ----------
  const GROUPS_KEY = 'fp_groups';
  const allGroups = () => getJSON(GROUPS_KEY, {});
  const writeGroups = (g) => { rawSet.call(LS, GROUPS_KEY, JSON.stringify(g)); };

  const queueGroup = (id) => {
    if (!BASE || !id) return;
    const o = groupOutbox(); o.add(id); saveGroupOutbox(o);
    if (token()) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 500); }
  };

  const removeLocalGroup = (id) => {
    const g = allGroups(); delete g[id]; writeGroups(g);
    const me = currentEmail();
    const ug = getJSON(`userGroup_${me}`, null);
    if (ug && ug.groupId === id) { LS.removeItem(`userGroup_${me}`); }   // szándékosan a patch-elt removeItem → szinkronizálódik
  };
  const currentEmail = () => (getJSON('currentUser', {}) || {}).email;

  const adoptGroup = (remote) => {
    const groups = allGroups();
    const merged = M.mergeGroup(groups[remote.id], remote);
    merged.synced = true;                       // a szerver már ismeri ezt a csoportot
    groups[remote.id] = merged;
    writeGroups(groups);
    return merged;
  };

  const pushGroups = async () => {
    const ob = groupOutbox();
    if (!ob.size) return true;
    let ok = true;
    for (const id of [...ob]) {
      const g = allGroups()[id];
      if (!g) { ob.delete(id); continue; }
      const r = await api('POST', '/api/groups/sync', { group: g });
      if (r.offline) { ok = false; break; }
      if (r.ok && r.data.left) { removeLocalGroup(id); ob.delete(id); emit('fp:groups-updated'); continue; }
      if (r.ok && r.data.group) { adoptGroup(r.data.group); ob.delete(id); emit('fp:groups-updated'); continue; }
      if (r.status === 403 || r.status === 400) { ob.delete(id); continue; }
      ok = false;
    }
    saveGroupOutbox(ob);
    return ok;
  };

  const pullGroups = async () => {
    const r = await api('GET', '/api/groups/mine');
    if (!r.ok) return false;
    const me = currentEmail();
    const before = JSON.stringify(allGroups());
    const remoteIds = new Set();
    (r.data.groups || []).forEach(g => { remoteIds.add(g.id); adoptGroup(g); });
    // Ha a szerver szerint már nem vagyok tag (pl. eltávolítottak), a helyi hivatkozást töröljük
    const ug = getJSON(`userGroup_${me}`, null);
    if (ug && ug.groupId && !remoteIds.has(ug.groupId) && !groupOutbox().has(ug.groupId)) {
      const local = allGroups()[ug.groupId];
      // csak akkor, ha a szerver már ismeri a csoportot (különben még feltöltésre vár)
      if (local && local.synced) { removeLocalGroup(ug.groupId); }
    }
    if (JSON.stringify(allGroups()) !== before) emit('fp:groups-updated');
    return true;
  };

  // Csatlakozás meghívókóddal – a szerveren keresi meg a csoportot
  const joinByCode = async (code, seed) => {
    const r = await api('POST', '/api/groups/join', { code, seed });
    if (r.ok && r.data.group) { return { ok: true, group: adoptGroup(r.data.group) }; }
    if (r.offline) return { ok: false, offline: true };
    return { ok: false, error: r.data.error || 'Ilyen meghívókódú csoportot nem találtunk.' };
  };

  // ---------- Értesítések ----------
  const pullNotifications = async () => {
    const since = Number(LS.getItem('fpLastNotif')) || 0;
    const r = await api('GET', '/api/notifications?since=' + since);
    if (!r.ok) return;
    const items = (r.data.items || []).slice().reverse();
    items.forEach(n => window.FitNotify && window.FitNotify.add(n, { fromServer: true, silentIfOld: !since }));
    if (items.length) setRaw('fpLastNotif', String(Math.max(...items.map(n => Date.parse(n.ts) || 0))));
    else if (!since) setRaw('fpLastNotif', String(r.data.now || Date.now()));
  };

  // ---------- Fő ciklus ----------
  const flush = async () => {
    if (busy || !BASE || !token()) return;
    busy = true;
    try { await pushKV(); await pushGroups(); } finally { busy = false; }
  };

  const tick = async () => {
    if (!BASE || !token() || document.hidden) return;
    await flush();
    const changed = await pullKV();
    await pullGroups();
    await pullNotifications();
    if (changed) emit('fp:data-updated');
  };

  const startPolling = (fast) => {
    clearInterval(timer);
    if (!BASE || !token()) return;
    timer = setInterval(tick, fast ? Math.min(8000, CFG.SYNC_INTERVAL_MS || 20000) : (CFG.SYNC_INTERVAL_MS || 20000));
  };

  // Bejelentkezés utáni első egyeztetés (a lap betöltése előtt, hogy már friss adatot lásson)
  const bootstrap = async () => {
    if (!BASE || !token()) return false;
    seedOutbox();
    await pullKV();            // a szerveren lévő adat felülírja a régebbi helyit
    await flush();
    await pullGroups();
    await pullNotifications();
    startPolling();
    return true;
  };

  // ---------- Fiók ----------
  const setSession = (data) => {
    setRaw('fpToken', data.token);
    setRaw('currentUser', JSON.stringify({ name: data.user.name, email: data.user.email }));
  };
  const login = async (email, password) => {
    const r = await api('POST', '/api/login', { email, password }, { noAuth: true });
    if (r.ok) { setSession(r.data); return { ok: true, user: r.data.user }; }
    return { ok: false, status: r.status, offline: r.offline, error: r.data.error };
  };
  const register = async (name, email, password) => {
    const r = await api('POST', '/api/register', { name, email, password }, { noAuth: true });
    if (r.ok) { setSession(r.data); return { ok: true, user: r.data.user }; }
    return { ok: false, status: r.status, offline: r.offline, error: r.data.error };
  };
  const logout = async () => {
    if (token()) {
      await Promise.race([flush(), new Promise(r => setTimeout(r, 1200))]);
      api('POST', '/api/logout', null, { keepalive: true, timeout: 2000 });
    }
    clearInterval(timer);
    LS.removeItem('fpToken'); LS.removeItem('fpLastPull'); LS.removeItem('fpLastNotif');
    rawRemove.call(LS, 'fpOutbox'); rawRemove.call(LS, 'fpSyncMeta'); rawRemove.call(LS, 'fpGroupOutbox');
  };

  // ---------- Indítás minden oldalon ----------
  const init = async () => {
    if (!BASE) { emit('fp:sync-status', { online: false, mode: 'local' }); return; }
    const ok = await available();
    if (!ok) { setOnline(false); return; }
    const user = getJSON('currentUser', null);
    if (user && token()) {
      const hadData = Number(LS.getItem('fpLastPull')) > 0;
      if (!hadData) { await bootstrap(); emit('fp:data-updated'); }
      else { startPolling(); tick(); }
    } else if (user && !token() && !/login\.html/.test(location.pathname)) {
      emit('fp:needs-relogin');
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    window.addEventListener('online', () => { setOnline(true); tick(); });
    window.addEventListener('beforeunload', () => { flush(); });
  };

  window.FitSync = {
    enabled: !!BASE, mode, token, available, api,
    login, register, logout, bootstrap, flush, tick, startPolling,
    queueGroup, joinByCode, isSynced,
    base: BASE
  };

  // Ha a szerverről friss adat érkezett egy már kirajzolt oldalra, egyszer újratöltjük
  window.addEventListener('fp:data-updated', () => {
    if (/login\.html/.test(location.pathname)) return;
    if (document.querySelector('.wp-overlay.open')) return;               // edzés közben nem zavarunk
    if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const last = Number(sessionStorage.getItem('fpReloadedAt')) || 0;
    if (Date.now() - last < 15000) return;
    sessionStorage.setItem('fpReloadedAt', String(Date.now()));
    location.reload();
  });

  init();
})();
