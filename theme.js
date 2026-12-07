// ==========================================
// MEGJELENÉS – téma, hangsúlyszín, lekerekítés, sűrűség, betű, kártyastílus, szekciók
// A <head>-ben töltődik be, így a beállítások villogás nélkül érvényesülnek.
// Mentés: fpAppearance (azonnali) + appearance_<email> (szerverrel szinkronizált).
// ==========================================
(() => {
  'use strict';
  const LS = window.localStorage;
  const root = document.documentElement;

  const DEFAULTS = { theme: 'auto', accent: '#0f766e', tone: 'warm', radius: 'mid', density: 'normal', font: 'system', size: 'm', cards: 'outline', motion: 'on', hide: [] };
  const ACCENTS = [
    ['#0f766e', 'Tengerzöld'], ['#4f46e5', 'Indigó'], ['#2563eb', 'Kék'], ['#c2410c', 'Terrakotta'],
    ['#b45309', 'Borostyán'], ['#be185d', 'Bordó rózsa'], ['#7c3aed', 'Szilva'], ['#475569', 'Pala']
  ];
  const SIZES = { s: '15px', m: '16px', l: '17.5px', xl: '19px' };

  const parse = (k) => { try { return JSON.parse(LS.getItem(k)); } catch (e) { return null; } };
  const userEmail = () => { const u = parse('currentUser'); return u && u.email; };
  const load = () => {
    const e = userEmail();
    return Object.assign({}, DEFAULTS, (e && parse('appearance_' + e)) || parse('fpAppearance') || {});
  };
  let state = load();

  // ---------- Színek ----------
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const mixWhite = (hex, t) => {
    const n = parseInt(hex.slice(1), 16);
    const m = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * t));
    return '#' + m.map(v => v.toString(16).padStart(2, '0')).join('');
  };
  const resolvedTheme = () => (state.theme === 'auto' ? (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : state.theme);

  const apply = () => {
    const theme = resolvedTheme();
    root.dataset.theme = theme;
    root.dataset.tone = state.tone;
    root.dataset.radius = state.radius;
    root.dataset.density = state.density;
    root.dataset.font = state.font;
    root.dataset.cards = state.cards;
    root.dataset.motion = state.motion;
    root.dataset.hide = (state.hide || []).join(' ');
    root.style.setProperty('--fs', SIZES[state.size] || SIZES.m);
    let accent = /^#[0-9a-f]{6}$/i.test(state.accent) ? state.accent : DEFAULTS.accent;
    if (theme === 'dark' && lum(accent) < 0.12) accent = mixWhite(accent, 0.38);   // sötét háttéren a sötét szín olvashatatlan
    root.style.setProperty('--primary', accent);
    root.style.setProperty('--on-primary', lum(accent) > 0.42 ? '#111111' : '#ffffff');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#f6f5f2');
  };

  const save = () => {
    const json = JSON.stringify(state);
    LS.setItem('fpAppearance', json);
    const e = userEmail();
    if (e) LS.setItem('appearance_' + e, json);          // a patch-elt setItem a szerverre is küldi
    apply();
    window.dispatchEvent(new CustomEvent('fp:appearance-changed', { detail: state }));
  };

  apply();
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.theme === 'auto') apply(); });
  // Más fülön vagy szinkron után módosult beállítás
  window.addEventListener('storage', (ev) => { if (ev.key === 'fpAppearance' || (ev.key || '').startsWith('appearance_')) { state = load(); apply(); } });

  // ---------- Panel ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let panel = null, backdrop = null;

  const opts = (key, list) => `<div class="ap-opts" data-key="${key}">${list.map(([v, label]) => `<button type="button" class="ap-opt ${state[key] === v ? 'on' : ''}" data-v="${v}">${esc(label)}</button>`).join('')}</div>`;
  const HIDE = [['live', 'Most edznek sáv'], ['goal', 'Csapatcél'], ['calories', 'Kalória a csoportban'], ['feed', 'Csapat aktivitás'], ['chat', 'Üzenőfal']];

  const animPref = () => {
    const FS = window.FitShared; const e = userEmail();
    if (!FS || !e) return true;
    return (FS.read('notifPrefs_' + e, {}) || {}).anim !== false;
  };

  const render = () => {
    panel.innerHTML = `
      <div class="ap-head"><strong>Megjelenés</strong><button type="button" class="icon-btn" data-ap="close" aria-label="Bezárás">✕</button></div>
      <div class="ap-body">
        <div class="ap-group"><span class="ap-label">Téma</span>${opts('theme', [['auto', 'Automatikus'], ['light', 'Világos'], ['dark', 'Sötét']])}</div>
        <div class="ap-group"><span class="ap-label">Hangsúlyszín</span>
          <div class="ap-swatches" data-key="accent">
            ${ACCENTS.map(([c, n]) => `<button type="button" class="ap-swatch ${state.accent.toLowerCase() === c ? 'on' : ''}" style="--c:${c}" data-v="${c}" title="${esc(n)}" aria-label="${esc(n)}"></button>`).join('')}
            <input type="color" class="ap-custom" value="${esc(state.accent)}" data-ap="custom" aria-label="Egyéni szín" title="Egyéni szín">
          </div>
        </div>
        <div class="ap-group"><span class="ap-label">Háttér tónusa</span>${opts('tone', [['warm', 'Meleg'], ['cool', 'Hűvös'], ['neutral', 'Semleges'], ['pure', 'Tiszta']])}</div>
        <div class="ap-group"><span class="ap-label">Lekerekítés</span>${opts('radius', [['sharp', 'Éles'], ['mid', 'Közepes'], ['round', 'Lekerekített']])}</div>
        <div class="ap-group"><span class="ap-label">Kártyák</span>${opts('cards', [['outline', 'Körvonal'], ['shadow', 'Árnyék'], ['flat', 'Lapos']])}</div>
        <div class="ap-group"><span class="ap-label">Sűrűség</span>${opts('density', [['compact', 'Kompakt'], ['normal', 'Normál'], ['roomy', 'Tágas']])}</div>
        <div class="ap-group"><span class="ap-label">Betűtípus</span>${opts('font', [['system', 'Rendszer'], ['rounded', 'Lekerekített'], ['serif', 'Szerifes'], ['readable', 'Olvasható'], ['mono', 'Fix szélességű']])}</div>
        <div class="ap-group"><span class="ap-label">Betűméret</span>${opts('size', [['s', 'Kicsi'], ['m', 'Normál'], ['l', 'Nagy'], ['xl', 'Extra nagy']])}</div>
        <div class="ap-group"><span class="ap-label">Mozgás</span>
          <label class="ap-toggle"><span>Animációk az felületen</span><input type="checkbox" data-ap="motion" ${state.motion !== 'reduced' ? 'checked' : ''}></label>
          <label class="ap-toggle"><span>Mozgó gyakorlat-bemutató</span><input type="checkbox" data-ap="anim" ${animPref() ? 'checked' : ''}></label>
        </div>
        <div class="ap-group"><span class="ap-label">Csoportoldal szekciói</span>
          ${HIDE.map(([k, n]) => `<label class="ap-toggle"><span>${esc(n)}</span><input type="checkbox" data-ap="show" data-k="${k}" ${(state.hide || []).includes(k) ? '' : 'checked'}></label>`).join('')}
        </div>
      </div>
      <div class="ap-foot"><button type="button" class="btn-secondary" data-ap="reset">Alaphelyzet</button><button type="button" class="btn-primary" data-ap="close">Kész</button></div>`;
  };

  const open = () => {
    if (!panel) {
      backdrop = document.createElement('div'); backdrop.className = 'ap-backdrop';
      panel = document.createElement('aside'); panel.className = 'ap-panel'; panel.setAttribute('aria-label', 'Megjelenés beállításai');
      document.body.appendChild(backdrop); document.body.appendChild(panel);
      backdrop.addEventListener('click', close);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      panel.addEventListener('click', onClick);
      panel.addEventListener('input', onInput);
    }
    state = load();
    render();
    requestAnimationFrame(() => { backdrop.classList.add('open'); panel.classList.add('open'); });
  };
  const close = () => { if (panel) { panel.classList.remove('open'); backdrop.classList.remove('open'); } };

  function onClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.ap === 'close') { close(); return; }
    if (t.dataset.ap === 'reset') { state = Object.assign({}, DEFAULTS); save(); render(); return; }
    const group = t.closest('[data-key]');
    if (group && t.dataset.v) {
      state[group.dataset.key] = t.dataset.v;
      save();
      group.querySelectorAll('.ap-opt, .ap-swatch').forEach(b => b.classList.toggle('on', b === t));
      if (group.dataset.key === 'accent') { const c = panel.querySelector('.ap-custom'); if (c) c.value = t.dataset.v; }
    }
  }
  function onInput(e) {
    const t = e.target;
    if (t.dataset.ap === 'custom') {
      state.accent = t.value; save();
      panel.querySelectorAll('.ap-swatch').forEach(b => b.classList.remove('on'));
    } else if (t.dataset.ap === 'motion') {
      state.motion = t.checked ? 'on' : 'reduced'; save();
    } else if (t.dataset.ap === 'anim') {
      const FS = window.FitShared; const em = userEmail();
      if (FS && em) { const p = FS.read('notifPrefs_' + em, {}) || {}; p.anim = t.checked; FS.write('notifPrefs_' + em, p); window.dispatchEvent(new CustomEvent('fp:prefs-changed')); }
    } else if (t.dataset.ap === 'show') {
      const hide = new Set(state.hide || []);
      if (t.checked) hide.delete(t.dataset.k); else hide.add(t.dataset.k);
      state.hide = [...hide]; save();
    }
  }

  // ---------- Gomb a fejlécben ----------
  const mountButton = () => {
    if (document.querySelector('[data-ap-open]')) return;
    const mk = (cls) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.setAttribute('data-ap-open', ''); b.setAttribute('aria-label', 'Megjelenés');
      b.title = 'Megjelenés';
      b.innerHTML = '<i data-lucide="palette"></i>';
      b.addEventListener('click', open);
      return b;
    };
    const bell = document.querySelector('button[aria-label^="Értesítések"], .notification-btn');
    if (bell && bell.parentNode) {
      bell.parentNode.insertBefore(mk('icon-btn ap-fab'), bell);
    } else {
      const b = mk('icon-btn ap-fab');
      b.style.cssText = 'position:fixed;top:12px;right:12px;z-index:50;background:var(--surface);border:1px solid var(--border)';
      document.body.appendChild(b);
    }
    if (window.lucide) window.lucide.createIcons();
  };
  const init = () => { mountButton(); setTimeout(mountButton, 600); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.FitTheme = { open, close, get: () => Object.assign({}, state), set: (patch) => { state = Object.assign(state, patch); save(); } };
})();
