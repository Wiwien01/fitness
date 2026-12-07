// ==========================================
// ÉRTESÍTÉSEK
//  • értesítési központ a csengő ikon mögött (minden oldalon)
//  • böngésző-értesítések (Notification API + service worker) – edzés közben, csoportról, emlékeztetők
//  • Web Push feliratkozás (a szerver zárt alkalmazásnál is tud értesíteni)
//  • edzés-emlékeztető beállítása (a szerver ütemezi; nyitott oldalon helyben is működik)
// ==========================================
(() => {
  'use strict';
  const FS = window.FitShared;
  const M = window.FPMerge;
  if (!FS) return;
  const { esc, read, write } = FS;
  const LS = window.localStorage;

  const user = () => FS.currentUser();
  const nKey = () => `notifications_${user().email}`;
  const settingsKey = () => `profileSettings_${user().email}`;
  const prefsKey = () => `notifPrefs_${user().email}`;
  const settings = () => Object.assign({ notifications: true, workoutReminder: false }, read(settingsKey(), {}));
  const prefs = () => Object.assign({ time: '18:00', days: [0, 1, 2, 3, 4], sound: true }, read(prefsKey(), {}));
  const hasNotifications = () => 'Notification' in window;
  const perm = () => (hasNotifications() ? Notification.permission : 'unsupported');
  const canSW = () => 'serviceWorker' in navigator && /^https?:$/.test(location.protocol);

  const ICONS = { reminder: 'alarm-clock', group_start: 'radio', group_chat: 'message-circle', group_cheer: 'heart', group_join: 'user-plus', group_joinwo: 'users', group_finish: 'trophy', system: 'bell', rest: 'timer' };
  const iconOf = (k) => ICONS[k] || 'bell';
  const MAX = 60;

  // ---------- Tárolás ----------
  const list = () => (user() ? read(nKey(), []) : []);
  const saveList = (l) => write(nKey(), l.slice(0, MAX));
  const unread = () => list().filter(n => !n.read).length;

  // ---------- Böngésző-értesítés ----------
  let swReg = null;
  const registerSW = () => {
    if (!canSW()) return Promise.resolve(null);
    if (!swReg) swReg = navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null);
    return swReg;
  };
  const system = async (n) => {
    if (perm() !== 'granted') return false;
    const opts = { body: n.body || '', tag: n.id || n.tag, data: { url: n.url || 'index.html' }, renotify: !!(n.id || n.tag), silent: !!n.silent, vibrate: n.silent ? undefined : [120, 60, 120] };
    try {
      const reg = await registerSW();
      if (reg && reg.showNotification) { await reg.showNotification(n.title, opts); return true; }
      const x = new Notification(n.title, opts);
      x.onclick = () => { window.focus(); if (n.url) location.href = n.url; x.close(); };
      return true;
    } catch (e) { return false; }
  };

  // ---------- Új értesítés ----------
  const add = (n, opts = {}) => {
    if (!user()) return false;
    const s = settings();
    if (/^group_/.test(n.kind || '') && s.notifications === false) return false;
    const l = list();
    const id = n.id || 'n_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    if (l.some(x => x.id === id)) return false;
    const rec = { id, kind: n.kind || 'system', title: n.title, body: n.body || '', url: n.url || '', ts: n.ts || new Date().toISOString(), read: false };
    l.unshift(rec);
    l.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
    saveList(l);
    refreshBadge();
    renderPanel();
    if (opts.silentIfOld) return true;
    const fresh = Date.now() - Date.parse(rec.ts) < 5 * 60000;
    if (!fresh) return true;
    if (document.hidden) system(rec);
    else if (!document.querySelector('.wp-overlay.open')) FS.toast(rec.title);
    return true;
  };
  const markAllRead = () => { const l = list(); l.forEach(n => { n.read = true; }); saveList(l); refreshBadge(); renderPanel(); };
  const markRead = (id) => { const l = list(); const n = l.find(x => x.id === id); if (n) { n.read = true; saveList(l); refreshBadge(); } };
  const clearAll = () => { saveList([]); refreshBadge(); renderPanel(); };

  // ---------- Engedély + push ----------
  const urlB64 = (b) => { const p = '='.repeat((4 - b.length % 4) % 4); const r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
  const subscribePush = async () => {
    const sync = window.FitSync;
    if (!sync || !sync.enabled || !sync.token() || !canSW() || !('PushManager' in window) || perm() !== 'granted') return false;
    try {
      const reg = await registerSW();
      if (!reg) return false;
      const k = await sync.api('GET', '/api/push/key', null, { noAuth: true });
      if (!k.ok) return false;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(k.data.publicKey) });
      let secret = LS.getItem('fpPushSecret');
      if (!secret) { secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join(''); LS.setItem('fpPushSecret', secret); }
      const r = await sync.api('POST', '/api/push/subscribe', { endpoint: sub.endpoint, secret });
      if (!r.ok) return false;
      const cfg = { base: sync.base, sub: r.data.id, secret };
      (navigator.serviceWorker.controller || reg.active || {}).postMessage && (navigator.serviceWorker.controller || reg.active).postMessage({ type: 'config', cfg });
      return true;
    } catch (e) { return false; }
  };
  const enable = async () => {
    if (!hasNotifications()) { FS.toast('Ez a böngésző nem támogatja az értesítéseket.'); return false; }
    const p = await Notification.requestPermission();
    renderPanel();
    if (p !== 'granted') { FS.toast(p === 'denied' ? 'Az értesítések le vannak tiltva a böngésző beállításaiban.' : 'Az értesítések nincsenek engedélyezve.'); return false; }
    await registerSW();
    const pushed = await subscribePush();
    FS.toast(pushed ? 'Értesítések bekapcsolva – zárt alkalmazásnál is értesítünk' : 'Értesítések bekapcsolva');
    system({ id: 'welcome', title: 'Értesítések bekapcsolva', body: 'Szólunk, ha lejár a pihenőidő, edzésidő van, vagy a csoportodban történik valami.', url: 'index.html' });
    return true;
  };

  // ---------- Emlékeztető ----------
  const trainedToday = () => FS.workoutHistory(user().email).some(w => FS.workoutDay(w) === FS.todayISO());
  const reminderPlan = () => {
    const plans = FS.getAllPlans ? FS.getAllPlans() : {};
    const g = FS.groupForUser ? FS.groupForUser(user().email) : null;
    const pid = LS.getItem('lastWorkoutPlan') || (g && g.planId) || '1';
    return { plan: plans[pid] || plans['1'] || null, planId: pid };
  };
  const buildReminder = () => {
    if (!user()) return;
    const p = prefs(), s = settings();
    const { plan } = reminderPlan();
    const names = plan && Array.isArray(plan.schedule) ? plan.schedule.map(e => (FS.isRestDay(e) ? null : e.name)) : new Array(7).fill('Edzés');
    const val = { enabled: !!s.workoutReminder, time: p.time, days: p.days, tz: new Date().getTimezoneOffset(), names, planTitle: plan ? plan.title : '' };
    const json = JSON.stringify(val);
    if (LS.getItem(`reminders_${user().email}`) !== json) LS.setItem(`reminders_${user().email}`, json);
  };
  // Nyitott oldalon helyben is szólunk (a szerver a zárt alkalmazást látja el)
  const localReminderCheck = () => {
    if (!user()) return;
    const s = settings(), p = prefs();
    if (!s.workoutReminder) return;
    const now = new Date();
    const dow = (now.getDay() + 6) % 7;
    if (!p.days.includes(dow)) return;
    const [hh, mm] = p.time.split(':').map(Number);
    const diff = now.getHours() * 60 + now.getMinutes() - (hh * 60 + mm);
    if (diff < 0 || diff > 15) return;
    const { plan } = reminderPlan();
    const entry = plan && plan.schedule ? plan.schedule[dow] : null;
    if (!entry || FS.isRestDay(entry) || trainedToday()) return;
    add({ id: `rem_${FS.todayISO()}`, kind: 'reminder', title: 'Edzésidő', body: `Ma: ${entry.name} · ${plan.title}. Indítsd el, és végigvezetünk!`, url: 'workout.html' }, { });
  };

  // ---------- Panel ----------
  const relTime = (iso) => {
    const d = (Date.now() - Date.parse(iso)) / 1000;
    if (d < 45) return 'most';
    if (d < 3600) return `${Math.round(d / 60)} perce`;
    if (d < 86400) return `${Math.round(d / 3600)} órája`;
    if (d < 172800) return 'tegnap';
    return new Date(iso).toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' });
  };
  let panel = null, backdrop = null;
  const DAYS = ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V'];

  const permHTML = () => {
    const p = perm();
    const sync = window.FitSync;
    const pushNote = sync && sync.enabled && sync.token() ? 'Zárt alkalmazásnál is kapsz értesítést.' : 'Csak megnyitott oldalnál működik (jelentkezz be szerverrel a háttér-értesítéshez).';
    if (p === 'unsupported') return '<div class="np-perm warn">Ez a böngésző nem támogatja az értesítéseket.</div>';
    if (p === 'denied') return '<div class="np-perm warn">A böngésző blokkolja az értesítéseket. Engedélyezd a címsor melletti lakat ikonnál.</div>';
    if (p === 'granted') return `<div class="np-perm ok">Böngésző-értesítések bekapcsolva<small>${esc(pushNote)}</small></div>`;
    return '<div class="np-perm"><span>Kapj értesítést a pihenőidő végén, edzésidőben és a csoportodról.</span><button type="button" class="btn-primary np-enable" data-np="enable">Bekapcsolás</button></div>';
  };

  const settingsHTML = () => {
    const s = settings(), p = prefs();
    const chips = DAYS.map((d, i) => `<button type="button" class="np-day ${p.days.includes(i) ? 'on' : ''}" data-np="day" data-day="${i}">${d}</button>`).join('');
    return `
      <details class="np-settings">
        <summary>Beállítások</summary>
        <label class="np-row"><span>Csoport értesítések</span><input type="checkbox" data-np="set-notifications" ${s.notifications !== false ? 'checked' : ''}></label>
        <label class="np-row"><span>Hang és rezgés edzés közben</span><input type="checkbox" data-np="set-sound" ${p.sound !== false ? 'checked' : ''}></label>
        <label class="np-row"><span>Edzés-emlékeztető</span><input type="checkbox" data-np="set-reminder" ${s.workoutReminder ? 'checked' : ''}></label>
        <div class="np-reminder ${s.workoutReminder ? '' : 'off'}">
          <label class="np-row"><span>Időpont</span><input type="time" data-np="time" value="${esc(p.time)}"></label>
          <div class="np-days">${chips}</div>
          <small>Csak az edzésnapokon szólunk, és ha aznap már edzettél, nem zavarunk.</small>
        </div>
        <button type="button" class="btn-secondary np-test" data-np="test">Teszt értesítés</button>
      </details>`;
  };

  const syncStatusHTML = () => {
    const sync = window.FitSync;
    const m = sync ? sync.mode() : 'local';
    const map = { synced: ['●', 'Szerverrel szinkronban'], offline: ['●', 'A szerver most nem érhető el, helyben mentünk'], guest: ['●', 'Jelentkezz be újra a szerveres mentéshez'], local: ['●', 'Helyi mód: az adatok ebben a böngészőben vannak'] };
    const [dot, txt] = map[m] || map.local;
    return `<div class="np-foot">${dot} ${esc(txt)}</div>`;
  };

  const renderPanel = () => {
    if (!panel || !user()) return;
    const l = list();
    const items = l.length ? l.map(n => `
      <button type="button" class="np-item ${n.read ? '' : 'unread'}" data-np="open" data-id="${esc(n.id)}" data-url="${esc(n.url)}">
        <span class="np-ico"><i data-lucide="${iconOf(n.kind)}"></i></span>
        <span class="np-txt"><b>${esc(n.title)}</b>${n.body ? `<small>${esc(n.body)}</small>` : ''}</span>
        <time>${relTime(n.ts)}</time>
      </button>`).join('') : '<div class="np-empty">Még nincs értesítésed.<small>Itt jelennek meg a csoport eseményei és az emlékeztetők.</small></div>';
    const open = panel.querySelector('.np-settings') && panel.querySelector('.np-settings').open;
    panel.innerHTML = `
      <div class="np-head"><strong>Értesítések</strong><span>${l.length ? '<button type="button" data-np="readall">Mind olvasott</button><button type="button" data-np="clear">Törlés</button>' : ''}</span></div>
      <div class="np-list">${items}</div>
      ${permHTML()}
      ${settingsHTML()}
      ${syncStatusHTML()}`;
    if (open) panel.querySelector('.np-settings').open = true;
    if (window.lucide) window.lucide.createIcons();
  };

  const openPanel = () => {
    if (!user()) return;
    if (!panel) {
      backdrop = document.createElement('div'); backdrop.className = 'np-backdrop';
      panel = document.createElement('div'); panel.className = 'np-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Értesítések');
      document.body.appendChild(backdrop); document.body.appendChild(panel);
      backdrop.addEventListener('click', closePanel);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });
      panel.addEventListener('click', onPanelClick);
      panel.addEventListener('change', onPanelChange);
    }
    renderPanel();
    backdrop.classList.add('open'); panel.classList.add('open');
  };
  const closePanel = () => { if (panel) { panel.classList.remove('open'); backdrop.classList.remove('open'); } };

  const saveSetting = (k, v) => { const s = read(settingsKey(), {}); s[k] = v; write(settingsKey(), s); window.dispatchEvent(new CustomEvent('fp:prefs-changed')); };
  const savePref = (k, v) => { const p = read(prefsKey(), {}); p[k] = v; write(prefsKey(), p); buildReminder(); window.dispatchEvent(new CustomEvent('fp:prefs-changed')); };

  async function onPanelClick(e) {
    const b = e.target.closest('[data-np]');
    if (!b) return;
    switch (b.dataset.np) {
      case 'readall': markAllRead(); break;
      case 'clear': clearAll(); break;
      case 'enable': await enable(); renderPanel(); break;
      case 'open': {
        markRead(b.dataset.id);
        const url = b.dataset.url;
        closePanel();
        if (url) location.href = url; else renderPanel();
        break;
      }
      case 'day': {
        const p = prefs(); const d = Number(b.dataset.day);
        const days = p.days.includes(d) ? p.days.filter(x => x !== d) : p.days.concat(d).sort();
        savePref('days', days); renderPanel(); panel.querySelector('.np-settings').open = true;
        break;
      }
      case 'test': {
        const rec = { id: 'test_' + Date.now(), kind: 'system', title: 'Teszt értesítés', body: 'Így fognak kinézni az értesítéseid.', url: '' };
        add(rec, { silentIfOld: true });
        if (perm() === 'granted') system(rec); else FS.toast('Kapcsold be a böngésző-értesítéseket is, hogy a rendszer is jelezzen.');
        const sync = window.FitSync;
        if (sync && sync.enabled && sync.token()) sync.api('POST', '/api/push/test');
        break;
      }
      default: break;
    }
  }
  function onPanelChange(e) {
    const t = e.target;
    switch (t.dataset.np) {
      case 'set-notifications': saveSetting('notifications', t.checked); break;
      case 'set-sound': savePref('sound', t.checked); break;
      case 'set-reminder': {
        saveSetting('workoutReminder', t.checked); buildReminder();
        if (t.checked && perm() === 'default') enable();
        renderPanel(); panel.querySelector('.np-settings').open = true;
        break;
      }
      case 'time': if (/^\d{2}:\d{2}$/.test(t.value)) savePref('time', t.value); break;
      default: break;
    }
  }

  // ---------- Jelvény a csengőn ----------
  const bells = () => document.querySelectorAll('button[aria-label="Értesítések"], .notification-btn');
  const refreshBadge = () => {
    const n = user() ? unread() : 0;
    bells().forEach(b => {
      b.classList.add('has-badge');
      let el = b.querySelector('.fp-badge');
      if (!el) { el = document.createElement('span'); el.className = 'fp-badge'; b.appendChild(el); }
      el.textContent = n > 9 ? '9+' : String(n);
      el.hidden = n === 0;
      b.setAttribute('aria-label', n ? `Értesítések (${n} új)` : 'Értesítések');
    });
    document.querySelectorAll('.notification-dot').forEach(d => d.classList.add('hidden'));
  };

  // ---------- Helyi módú csoport-értesítések (több fül / fiók ugyanabban a böngészőben) ----------
  window.addEventListener('storage', (e) => {
    if (!user()) return;
    if (e.key === `notifications_${user().email}`) { refreshBadge(); renderPanel(); return; }
    if (e.key !== 'fp_groups' || !e.newValue || !M) return;
    try {
      const oldG = JSON.parse(e.oldValue || '{}'), newG = JSON.parse(e.newValue);
      Object.keys(newG).forEach(id => {
        if (!oldG[id]) return;                                    // frissen csatlakozott csoport régi üzeneteit nem jelezzük
        M.groupNotifications(oldG[id], newG[id]).filter(n => n.to === user().email).forEach(n => add(n));
      });
    } catch (err) { /* hibás adat – kihagyjuk */ }
  });

  // ---------- Indítás ----------
  const init = () => {
    if (!user()) return;
    bells().forEach(b => b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); (panel && panel.classList.contains('open')) ? closePanel() : openPanel(); }));
    refreshBadge();
    buildReminder();
    localReminderCheck();
    setInterval(localReminderCheck, 30000);
    if (perm() === 'granted') { registerSW(); subscribePush(); }
    window.addEventListener('fp:sync-status', () => { if (panel && panel.classList.contains('open')) renderPanel(); });
    window.addEventListener('fp:local-change', (e) => { if (e.detail && e.detail.key === 'lastWorkoutPlan') buildReminder(); });
    window.addEventListener('fp:needs-relogin', () => FS.toast('A szerveres mentéshez jelentkezz be újra.'));
    window.addEventListener('fp:auth-lost', () => FS.toast('A munkamenet lejárt – jelentkezz be újra a szinkronhoz.'));
    // Más oldalról érkező navigáció (értesítésre kattintás) után az értesítések listája friss
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshBadge(); localReminderCheck(); } });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.FitNotify = { add, list, unread, markAllRead, enable, system, openPanel, closePanel, subscribePush, buildReminder, permission: perm, prefs, registerSW };
})();
