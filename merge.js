// ==========================================
// CSOPORT-EGYESÍTŐ LOGIKA (böngésző + Node szerver közös kódja)
// A csoport egy dokumentum, amit több eszköz is módosíthat. A szerver és a kliens
// ugyanezzel a függvénnyel olvasztja össze a változatokat, így nem vész el üzenet,
// szurkolás vagy új tag, ha két eszköz egyszerre ír.
// ==========================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FPMerge = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ts = (v) => { const n = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(n) ? n : 0; };
  const MAX_MESSAGES = 300;
  const LIVE_TTL = 4 * 3600 * 1000;       // 4 óra után a „most edz” jelzés elévül
  const LIVE_ENDED_KEEP = 60 * 1000;      // a lezárt jelzést 1 percig tartjuk meg (a többi eszköznek)

  const msgKey = (m) => `${m.ts || ''}|${m.email || m.actor || m.author || ''}|${m.kind || ''}|${m.text || ''}`;
  const cheerKey = (c) => `${c.from}|${c.to}|${c.day}`;

  function mergeGroup(a, b) {
    if (!a) return clone(b);
    if (!b) return clone(a);
    // Skalár mezők: a frissebb metaTs nyer (döntetlennél a bejövő)
    const newer = ts(b.metaTs) >= ts(a.metaTs) ? b : a;
    const older = newer === b ? a : b;
    const out = Object.assign({}, older, newer);

    // Kilépések (sírkövek)
    const left = Object.assign({}, a.left || {});
    Object.keys(b.left || {}).forEach(k => { if (ts(b.left[k]) > ts(left[k])) left[k] = b.left[k]; });

    // Tagok
    const members = new Map();
    [].concat(a.members || [], b.members || []).forEach(m => {
      if (!m || !m.email) return;
      const prev = members.get(m.email);
      if (!prev) { members.set(m.email, Object.assign({}, m)); return; }
      const keep = ts(m.joinedAt) >= ts(prev.joinedAt) ? m : prev;
      const merged = Object.assign({}, prev, keep);
      if (prev.role === 'admin' || m.role === 'admin') merged.role = 'admin';
      members.set(m.email, merged);
    });
    out.members = [...members.values()].filter(m => m.demo || !left[m.email] || ts(m.joinedAt) > ts(left[m.email]));
    // Ha nincs admin, az első valódi tag lesz az
    const reals = out.members.filter(m => !m.demo);
    if (reals.length && !reals.some(m => m.role === 'admin') && !out.public) reals[0].role = 'admin';
    out.left = left;

    // Üzenetek
    const msgs = new Map();
    [].concat(a.messages || [], b.messages || []).forEach(m => { if (m) msgs.set(msgKey(m), m); });
    out.messages = [...msgs.values()].sort((x, y) => ts(x.ts) - ts(y.ts)).slice(-MAX_MESSAGES);

    // Szurkolások
    const cheers = new Map();
    [].concat(a.cheers || [], b.cheers || []).forEach(c => { if (c) cheers.set(cheerKey(c), c); });
    out.cheers = [...cheers.values()].slice(-500);

    // „Most edz” jelzések és összesítők: tagonként a frissebb nyer
    out.live = mergeByUpdated(a.live, b.live);
    const now = Date.now();
    Object.keys(out.live).forEach(k => {
      const l = out.live[k];
      if (!l || now - ts(l.updatedAt) > LIVE_TTL || (l.ended && now - ts(l.updatedAt) > LIVE_ENDED_KEEP)) delete out.live[k];
    });
    out.summaries = mergeByUpdated(a.summaries, b.summaries);
    // Kilépett tag adatait nem tartjuk meg
    Object.keys(left).forEach(email => {
      const m = out.members.find(x => x.email === email);
      if (!m) { delete out.live[email]; delete out.summaries[email]; }
    });
    return out;
  }

  function mergeByUpdated(x, y) {
    const out = Object.assign({}, x || {});
    Object.keys(y || {}).forEach(k => {
      if (!out[k] || ts(y[k] && y[k].updatedAt) >= ts(out[k] && out[k].updatedAt)) out[k] = y[k];
    });
    return out;
  }

  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ---------- Értesítések a csoport változásaiból ----------
  // Visszaadja, kinek mit kell jeleznie azok alapján az üzenetek alapján, amelyek az `oldG`-ben még nem voltak meg.
  function groupNotifications(oldG, newG) {
    if (!newG) return [];
    const known = new Set(((oldG && oldG.messages) || []).map(msgKey));
    const out = [];
    const reals = (newG.members || []).filter(m => !m.demo);
    (newG.messages || []).forEach(m => {
      if (known.has(msgKey(m))) return;
      // Régi (kind nélküli) rendszerüzeneteknél nem találgatunk
      const kind = m.kind || (m.system ? null : 'chat');
      if (!kind || kind === 'leave') return;
      const actor = m.email || m.actor || null;
      const who = m.author && m.author !== 'Rendszer' ? m.author : (m.actorName || '');
      let title, body, url = 'index.html';
      if (kind === 'chat') { title = newG.name; body = `${who}: ${m.text}`; }
      else if (kind === 'start') { title = `${who} most edz`; body = `${newG.name} · ${m.text}`; url = `workout-detail.html?id=${encodeURIComponent(newG.planId)}&start=today&group=${encodeURIComponent(newG.id)}`; }
      else if (kind === 'finish') { title = `${who} befejezte az edzést`; body = m.text; }
      else if (kind === 'join') { title = `Új tag: ${who}`; body = `Csatlakozott: ${newG.name}`; }
      else if (kind === 'cheer') { title = `${who} szurkol neked`; body = newG.name; }
      else if (kind === 'joinwo') { title = `${who} csatlakozott az edzésedhez`; body = m.text; }
      else return;
      reals.forEach(r => {
        if (r.email === actor) return;
        if ((kind === 'cheer' || kind === 'joinwo') && r.email !== m.to) return;
        out.push({ to: r.email, id: `g_${newG.id}_${hashStr(msgKey(m))}`, kind: 'group_' + kind, title, body, url, groupId: newG.id, ts: m.ts || new Date().toISOString() });
      });
    });
    return out;
  }

  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  return { mergeGroup, groupNotifications, msgKey, ts, hashStr };
});
