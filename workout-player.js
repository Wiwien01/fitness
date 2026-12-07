// ==========================================
// EDZÉSLEJÁTSZÓ – teljes képernyős, végigvezető edzéskísérő
// Használat: WorkoutPlayer.open({ plan, planId, dayIndex, plans? })
//  - Vezetés: bemelegítés → gyakorlatonként sorozatok (technikai tippel) → pihenő-visszaszámlálás
//             hanggal, rezgéssel, felolvasással és értesítéssel → összegzés
//  - Idő alapú gyakorlatoknál (pl. „15 perc”) beépített időzítő
//  - Megszakadt edzés folytatható (activeWorkout_<email>)
//  - Csoportos edzésnél a csoporttársak látják, hogy épp edzel és hol tartasz
// Mentés: workoutHistory_<email> (profil „Előzmények” + szerver)
// ==========================================
(() => {
  'use strict';
  const FS = window.FitShared;
  if (!FS) return;
  const { esc } = FS;

  const DAY_SHORT = ['Hé', 'Ke', 'Sze', 'Csü', 'Pé', 'Szo', 'Va'];
  const RING_C = 2 * Math.PI * 54;
  const RESUME_MAX_AGE = 8 * 3600 * 1000;

  let root = null, S = null;
  const timers = { clock: null, rest: null, ready: null, tx: null };

  const icons = () => { if (window.lucide) window.lucide.createIcons(); };
  const mmss = (sec) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;
  const user = () => FS.currentUser();
  const weightsKey = () => `workoutWeights_${user().email}`;
  const activeKey = () => `activeWorkout_${user().email}`;
  const prefsKey = () => `notifPrefs_${user().email}`;
  const prefs = () => Object.assign({ sound: true, voice: false, anim: true }, FS.read(prefsKey(), {}));
  const setPref = (k, v) => { const p = FS.read(prefsKey(), {}); p[k] = v; FS.write(prefsKey(), p); window.dispatchEvent(new CustomEvent('fp:prefs-changed')); };
  const vibrate = (p) => { try { if (prefs().sound !== false && navigator.vibrate) navigator.vibrate(p); } catch (e) { /* nem kritikus */ } };

  // ---------- Hang, felolvasás, ébren tartás ----------
  let audio = null;
  const beep = (freq = 880, dur = 0.12, vol = 0.18) => {
    if (prefs().sound === false) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* nincs hang – nem baj */ }
  };
  const speak = (text) => {
    if (!prefs().voice || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'hu-HU'; u.rate = 1.02;
      window.speechSynthesis.speak(u);
    } catch (e) { /* nem kritikus */ }
  };
  let wakeLock = null;
  const keepAwake = async () => {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } }
    catch (e) { /* nem támogatott / elutasítva */ }
  };
  const releaseAwake = () => { try { if (wakeLock) wakeLock.release(); } catch (e) { /* nem kritikus */ } wakeLock = null; };

  // ---------- Gyakorlat-animációk ----------
  let animCtls = [];
  const clearAnims = () => { animCtls.forEach(c => { try { c.destroy(); } catch (e) { /* nem kritikus */ } }); animCtls = []; };
  const animOn = () => prefs().anim !== false && window.ExerciseAnim;
  const animHTML = (name, cls = '') => (animOn() && window.ExerciseAnim.has(name)
    ? `<div class="wp-anim ${cls}" data-el="anim" data-name="${esc(name)}"></div>` : '');
  const mountAnims = () => {
    clearAnims();
    if (!animOn() || !root) return;
    root.querySelectorAll('[data-el="anim"]').forEach(h => {
      const c = window.ExerciseAnim.mount(h, h.dataset.name);
      if (c) animCtls.push(c);
    });
  };

  // ---------- Technikai tippek ----------
  const TIPS = [
    [/guggol/i, 'Térd a lábfej irányába, törzs feszes, kontrolláltan süllyedj mélyre.'],
    [/felhúz|román|rdl/i, 'Egyenes hát, a rúd közel a lábszárhoz, a mozdulat a csípőből indul.'],
    [/fekvenyom|pados|ferde|incline|mellről nyom/i, 'Lapockák összehúzva, talp a földön – a rudat a mell közepéig engedd.'],
    [/vállból|vállnyom|kézi súlyzós nyom/i, 'Feszes törzs, ne dőlj hátra, a mozdulat végén nyújtsd ki teljesen.'],
    [/evez/i, 'A könyököt a törzs mellett húzd hátra, a végén szorítsd össze a lapockákat.'],
    [/húzódzkod|lehúz|mellhez/i, 'Először a lapockát told le, ne lendíts – a mellkas menjen a rúd felé.'],
    [/oldalemel/i, 'Könyök enyhén hajlítva, vállmagasságig emelj, lassan engedd vissza.'],
    [/facepull|arcrahúz/i, 'Könyök magasan, a kötelet az arcod felé húzd, a végén fordítsd ki a kezed.'],
    [/tricepsz|koponya|letolás|tolódzkod/i, 'A könyök maradjon a törzs mellett, csak az alkar mozogjon.'],
    [/bicepsz|kalapács/i, 'Ne lendíts – a könyök fixen a törzs mellett, lassan engedd le.'],
    [/lábtol/i, 'A derék végig a háttámlán, a térd ne zárjon be a mozdulat végén.'],
    [/kitörés|fellépés/i, 'Az elöl lévő térd a lábfej felett, a törzs függőleges.'],
    [/vádli/i, 'Teljes nyújtás lent, rövid csúcspont fent.'],
    [/has|core|plank/i, 'Feszes törzs, ne ess be a derékba, egyenletesen lélegezz.'],
    [/kardió|séta|kötélugrás|zóna/i, 'Beszélgethető tempó – ez fejleszti az állóképességet.'],
    [/mobil|nyújt|glute|kagyló|rotátor|gumiszalag|smr|henger|egyensúly/i, 'Lassú, kontrollált mozdulatok, a fájdalomhatár alatt maradj.'],
    [/kettlebell/i, 'A lendület a csípőből jön, a hát végig egyenes.']
  ];
  const tipFor = (name) => { const t = TIPS.find(([re]) => re.test(name)); return t ? t[1] : 'Kontrollált tempó: 2 mp le, 1 mp fel – a technika előbb van, mint a súly.'; };

  // ---------- Gyakorlat szövegének értelmezése ----------
  // "Fekvenyomás rúddal: 4x8-10" -> 4 sorozat, "8-10" ismétlés
  const parseExercise = (raw, weights) => {
    const t = String(raw).trim();
    let name = t, sets = 1, reps = '', unit = 'rep', m;

    if ((m = t.match(/^(.*?)\s*:?\s*(\d+)\s*[x×]\s*(.+)$/i))) {
      name = m[1].trim() || t; sets = Math.min(10, Math.max(1, Number(m[2]))); reps = m[3].trim();
    } else if ((m = t.match(/^(.*?)\s*:?\s*(\d+)\s*kör/i))) {
      name = m[1].trim() || t; sets = Math.min(10, Math.max(1, Number(m[2]))); unit = 'round';
    } else if ((m = t.match(/^(.*?)\s*:?\s*(\d+)\s*perc/i))) {
      name = m[1].trim() || t; sets = 1; reps = `${m[2]} perc`; unit = 'time';
    }

    const firstNum = parseInt(reps, 10);
    let rest = 0;
    if (sets > 1 || unit === 'round') rest = firstNum && firstNum <= 6 ? 120 : firstNum && firstNum >= 12 ? 60 : 75;
    else if (unit === 'rep' && reps) rest = 60;

    const key = name.toLowerCase();
    const seconds = unit === 'time' ? Math.max(1, parseInt(reps, 10) || 1) * 60 : 0;
    return { name, raw: t, sets, reps, unit, rest, seconds, done: 0, skipped: false,
      weight: weights[key] != null ? String(weights[key]) : '', lastWeight: weights[key] != null ? weights[key] : null, key };
  };

  const targetLabel = (ex) => {
    if (ex.unit === 'round') return `${ex.sets} kör`;
    if (ex.unit === 'time') return ex.reps;
    if (ex.reps) return `${ex.sets} sorozat × ${ex.reps} ismétlés`;
    return 'Szabad ütemben, saját tempóban';
  };
  const spokenTarget = (ex) => {
    if (ex.unit === 'round') return `${ex.sets} kör`;
    if (ex.unit === 'time') return ex.reps;
    if (ex.reps) return `${ex.sets} sorozat, ${ex.reps} ismétlés`;
    return 'saját tempóban';
  };
  const setNoun = (ex) => ex.unit === 'round' ? 'kör' : 'sorozat';

  // ---------- Állapot ----------
  const loadDay = () => {
    const entry = (S.plan.schedule || [])[S.dayIndex] || null;
    S.entry = entry;
    S.rest = FS.isRestDay(entry);
    const weights = FS.read(weightsKey(), {});
    S.exercises = S.rest ? [] : (entry.details || []).map(d => parseExercise(d, weights));
    S.idx = 0;
  };
  const totalSets = () => S.exercises.reduce((a, e) => a + e.sets, 0);
  const doneSets = () => S.exercises.reduce((a, e) => a + e.done, 0);
  const pct = () => (totalSets() ? Math.round(doneSets() / totalSets() * 100) : 0);
  const elapsed = () => S.startedAt ? Math.floor((Date.now() - S.startedAt) / 1000) : 0;
  const stopTimers = () => { Object.keys(timers).forEach(k => { clearInterval(timers[k]); timers[k] = null; }); };

  // ---------- Csoport ----------
  const groupCtx = () => {
    try {
      const g = FS.groupForUser(user().email);
      if (g && String(g.planId) === String(S.planId)) return g;
    } catch (e) { /* nincs csoport */ }
    return null;
  };
  const shares = () => FS.publicProfile(user().email);
  const liveInfo = () => {
    const ex = S.exercises[S.idx];
    return { label: `${S.entry.name}${S.phase === 'rest' ? ' · pihenő' : ex ? ' · ' + ex.name : ''}`, progress: pct(), planId: S.planId, dayIndex: S.dayIndex };
  };
  const publishLive = () => { if (S && S.shared && shares()) FS.setLive(user().email, liveInfo()); };
  const clearLive = () => { if (S && S.shared) FS.setLive(user().email, null); };

  // Akik ugyanazt az edzésnapot csinálják most: látszik, hol tartanak
  const renderPartners = () => {
    if (!root || !S) return;
    const box = el('partners');
    const g = (S.phase === 'exercise' || S.phase === 'rest') ? groupCtx() : null;
    const me = user().email;
    const now = Date.now();
    const list = g ? Object.entries(g.live || {}).filter(([e, l]) => e !== me && l && !l.ended && now - Date.parse(l.updatedAt) < 90 * 60000
      && String(l.planId) === String(S.planId) && Number(l.dayIndex) === Number(S.dayIndex)) : [];
    if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = '<span class="wp-partners-title"><i data-lucide="users"></i> Veled edz</span>' + list.map(([, l]) => `
      <span class="wp-partner"><b>${esc((l.name || '').split(' ')[0])}</b><i><span style="--w:${Math.max(0, Math.min(100, Number(l.progress) || 0))}%"></span></i><small>${Number(l.progress) || 0}%</small></span>`).join('');
    icons();
  };
  window.addEventListener('fp:groups-updated', renderPartners);
  window.addEventListener('storage', (e) => { if (e.key === 'fp_groups') renderPartners(); });

  // ---------- Megszakadt edzés mentése / folytatása ----------
  const persist = () => {
    if (!S || !user() || !S.startedAt || S.phase === 'done' || S.phase === 'intro' || S.phase === 'ready') return;
    FS.write(activeKey(), {
      planId: S.planId, dayIndex: S.dayIndex, idx: S.idx, elapsed: elapsed(), savedAt: Date.now(), shared: !!S.shared,
      exercises: S.exercises.map(e => ({ done: e.done, weight: e.weight, skipped: e.skipped }))
    });
  };
  const clearActive = () => { try { if (user()) localStorage.removeItem(activeKey()); } catch (e) { /* nem kritikus */ } };
  const getActive = () => {
    if (!user()) return null;
    const a = FS.read(activeKey(), null);
    if (!a || Date.now() - a.savedAt > RESUME_MAX_AGE) { if (a) clearActive(); return null; }
    const plans = FS.getAllPlans ? FS.getAllPlans() : {};
    if (!plans[a.planId]) return null;
    return { a, plans };
  };

  // ---------- Váz ----------
  const build = () => {
    if (root) return;
    root = document.createElement('div');
    root.className = 'wp-overlay';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Edzés');
    root.innerHTML = `
      <div class="wp-shell">
        <header class="wp-top">
          <button type="button" class="wp-icon" data-act="close" aria-label="Bezárás"><i data-lucide="x"></i></button>
          <div class="wp-title"><span data-el="plan"></span><strong data-el="day"></strong></div>
          <div class="wp-top-right">
            <button type="button" class="wp-icon wp-tool" data-act="tsound" data-el="tsound" aria-label="Hang és rezgés" title="Hang és rezgés"><i data-lucide="volume-2"></i></button>
            <button type="button" class="wp-icon wp-tool" data-act="tvoice" data-el="tvoice" aria-label="Hangos vezetés" title="Hangos vezetés"><i data-lucide="megaphone"></i></button>
            <button type="button" class="wp-icon wp-tool" data-act="tanim" data-el="tanim" aria-label="Mozdulat-animáció" title="Mozdulat-animáció"><i data-lucide="activity"></i></button>
            <button type="button" class="wp-finish-now" data-act="finishnow" data-el="finishnow" hidden>Befejezés</button>
            <div class="wp-clock" data-el="clock" hidden>0:00</div>
          </div>
        </header>
        <div class="wp-partners" data-el="partners" hidden></div>
        <div class="wp-progress" data-el="progress" hidden><div class="wp-progress-fill" data-el="pfill"></div></div>
        <main class="wp-stage" data-el="stage" aria-live="polite"></main>
      </div>`;
    document.body.appendChild(root);
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('open')) requestClose(); });
    document.addEventListener('visibilitychange', () => {
      if (!S) return;
      if (!document.hidden) { keepAwake(); if (S.phase === 'rest') tickRest(); if (S.phase === 'exercise' && S.tx && S.tx.running) tickTx(); }
    });
  };
  const el = (name) => root.querySelector(`[data-el="${name}"]`);

  const syncTools = () => {
    const p = prefs();
    const s = el('tsound'), v = el('tvoice');
    s.classList.toggle('off', p.sound === false);
    el('tanim').classList.toggle('off', p.anim === false);
    v.classList.toggle('on', !!p.voice);
    s.innerHTML = `<i data-lucide="${p.sound === false ? 'volume-x' : 'volume-2'}"></i>`;
    v.hidden = !('speechSynthesis' in window);
  };

  const render = (phase, anim = 'up') => {
    S.phase = phase;
    const stage = el('stage');
    const html = phase === 'intro' ? introHTML()
      : phase === 'ready' ? readyHTML()
      : phase === 'exercise' ? exerciseHTML()
      : phase === 'rest' ? restHTML()
      : doneHTML();
    stage.innerHTML = `<div class="wp-screen wp-anim-${anim}">${html}</div>`;
    stage.scrollTop = 0;

    el('plan').textContent = S.plan.title;
    el('day').textContent = S.entry ? `${S.entry.day} · ${S.entry.name}` : '';
    const active = phase === 'exercise' || phase === 'rest';
    el('progress').hidden = !(active || phase === 'done' || phase === 'ready');
    el('clock').hidden = !active;
    el('finishnow').hidden = !(active && doneSets() > 0);
    syncTools();
    updateProgress();
    icons();
    if (phase === 'exercise' || phase === 'rest') mountAnims(); else clearAnims();
    renderPartners();
    if (phase === 'done') countUp();
    persist();
  };

  const updateProgress = () => { el('pfill').style.width = pct() + '%'; };

  // ---------- Képernyők ----------
  const liveBannerHTML = () => {
    const g = groupCtx();
    if (!g) return '';
    if (S.joinEmail) {
      const target = (g.members.find(m => m.email === S.joinEmail) || {}).name || 'csoporttárs';
      return `<div class="wp-group join"><i data-lucide="user-plus"></i><div><b>Csatlakozol ${esc(target)} edzéséhez</b><small>Ugyanazt a napot csináljátok – látjátok egymás haladását, ${esc(target.split(' ')[0])} pedig értesítést kap.</small></div></div>`;
    }
    const me = user().email;
    const now = Date.now();
    const others = Object.entries(g.live || {}).filter(([e, l]) => e !== me && l && !l.ended && now - Date.parse(l.updatedAt) < 90 * 60000);
    const who = others.length ? `Most edz: <b>${others.map(([, l]) => esc(l.name)).join(', ')}</b>` : 'Még senki nem kezdte el – légy te az első!';
    return `<div class="wp-group"><i data-lucide="users"></i><div><b>Közös edzés · ${esc(g.name)}</b><small>${who}${shares() ? '' : ' · A profilod privát, ezért a többiek nem látják az edzésed.'}</small></div></div>`;
  };

  const introHTML = () => {
    const sched = S.plan.schedule || [];
    const todayIdx = (new Date().getDay() + 6) % 7;
    const chips = sched.map((e, i) => `
      <button type="button" class="wp-chip ${i === S.dayIndex ? 'active' : ''} ${FS.isRestDay(e) ? 'rest' : ''} ${i === todayIdx ? 'today' : ''}" data-act="day" data-day="${i}">
        <span>${DAY_SHORT[i] || esc(e.day.slice(0, 2))}</span><i></i>
      </button>`).join('');

    const planSelect = S.plans ? `
      <label class="wp-field"><span>Edzésterv</span>
        <select data-act="plan">${Object.keys(S.plans).map(id => `<option value="${esc(id)}" ${id === S.planId ? 'selected' : ''}>${esc(S.plans[id].title)}</option>`).join('')}</select>
      </label>` : '';

    let body;
    if (S.rest) {
      body = `<div class="wp-rest-day"><div class="wp-rest-emoji"><i data-lucide="moon"></i></div>
        <h3>${esc(S.entry ? S.entry.name : 'Pihenőnap')}</h3>
        <p>A regeneráció is az edzés része. Válassz másik napot, ha ma mégis edzenél.</p></div>`;
    } else if (!S.exercises.length) {
      body = '<div class="wp-rest-day"><p>Ehhez a naphoz nincs gyakorlat megadva.</p></div>';
    } else {
      const sets = totalSets();
      const estSec = S.exercises.reduce((a, e) => a + (e.unit === 'time' ? e.seconds : e.sets > 1 ? e.sets * (40 + e.rest) : 120), 0);
      body = `
        <div class="wp-meta">
          <div><b>${S.exercises.length}</b><span>gyakorlat</span></div>
          <div><b>${sets}</b><span>sorozat</span></div>
          <div><b>~${Math.max(5, Math.round(estSec / 60 / 5) * 5)}</b><span>perc</span></div>
        </div>
        <ol class="wp-ex-list">
          ${S.exercises.map((e, i) => `<li style="--i:${i}"><span class="n">${i + 1}</span><span class="t"><b>${esc(e.name)}</b><small>${esc(targetLabel(e))}</small></span></li>`).join('')}
        </ol>`;
    }
    const canStart = !S.rest && S.exercises.length > 0;
    return `
      <div class="wp-intro">
        ${planSelect}
        <div class="wp-days">${chips}</div>
        ${canStart ? liveBannerHTML() : ''}
        ${body}
        <button type="button" class="wp-primary" data-act="start" ${canStart ? '' : 'disabled'}>
          <i data-lucide="play"></i> ${canStart ? 'Edzés indítása' : 'Válassz edzésnapot'}
        </button>
      </div>`;
  };

  const readyHTML = () => `
    <div class="wp-ready">
      <div class="wp-ready-label">Készülj!</div>
      <div class="wp-ready-num tick" data-el="rnum">${S.readyLeft}</div>
      <div class="wp-warm">
        <b>Bemelegítés</b>
        <p>Pár perc könnyű kardió és kar-, váll-, csípőkörzés. Az első gyakorlatnál végezz 1–2 könnyű bemelegítő sorozatot is.</p>
      </div>
      <div class="wp-ready-first">Első gyakorlat: <b>${esc(S.exercises[0].name)}</b> · ${esc(targetLabel(S.exercises[0]))}</div>
      <button type="button" class="wp-ghost wp-ready-skip" data-act="skipready">Mehet azonnal</button>
    </div>`;

  const timerHTML = (ex) => {
    const tx = S.tx || { remaining: ex.seconds, running: false };
    return `
      <div class="wp-timer ${tx.running ? 'running' : ''}">
        <div class="wp-timer-time" data-el="txtime">${mmss(tx.remaining)}</div>
        <div class="wp-timer-btns">
          <button type="button" data-act="txtoggle">${tx.running ? '<i data-lucide="pause"></i> Szünet' : `<i data-lucide="play"></i> ${tx.remaining < ex.seconds ? 'Folytatás' : 'Időzítő indítása'}`}</button>
          <button type="button" data-act="txreset" ${tx.remaining === ex.seconds && !tx.running ? 'disabled' : ''}><i data-lucide="rotate-ccw"></i></button>
        </div>
      </div>`;
  };

  const exerciseHTML = () => {
    const ex = S.exercises[S.idx];
    const next = S.exercises[S.idx + 1];
    const dots = Array.from({ length: ex.sets }, (_, i) => {
      const state = i < ex.done ? 'done' : i === ex.done ? 'current' : 'todo';
      const pop = S.pop === `${S.idx}:${i}` ? 'pop' : '';
      return `<button type="button" class="wp-set ${state} ${pop}" data-act="dot" data-set="${i}" aria-label="${i + 1}. ${setNoun(ex)}"><span class="num">${i + 1}</span><i data-lucide="check"></i></button>`;
    }).join('');
    S.pop = null;

    const allDone = ex.done >= ex.sets;
    const btnLabel = allDone ? 'Következő gyakorlat' : ex.sets > 1 ? `${ex.done + 1}. ${setNoun(ex)} kész` : 'Gyakorlat kész';
    const showWeight = ex.unit !== 'time';
    const setLine = ex.sets > 1 && !allDone ? `<div class="wp-now">${ex.done + 1}. ${setNoun(ex)} / ${ex.sets}${ex.reps && ex.unit === 'rep' ? ` · cél: <b>${esc(ex.reps)}</b> ismétlés` : ''}</div>` : '';

    return `
      <div class="wp-exercise">
        <div class="wp-step">${S.idx + 1} / ${S.exercises.length} gyakorlat</div>
        <h2 class="wp-ex-name">${esc(ex.name)}</h2>
        <div class="wp-target">${esc(targetLabel(ex))}</div>
        ${setLine}
        <div class="wp-howto">
          ${animHTML(ex.name)}
          <div class="wp-tip"><i data-lucide="lightbulb"></i><span>${esc(tipFor(ex.name))}</span></div>
        </div>
        ${ex.unit === 'time' && !allDone ? timerHTML(ex) : ''}
        <div class="wp-sets" role="group" aria-label="Sorozatok">${dots}</div>
        ${showWeight ? `
        <div class="wp-weight">
          <label for="wpWeight">Súly (kg)</label>
          <div class="wp-weight-ctl">
            <button type="button" data-act="wminus" aria-label="Kevesebb"><i data-lucide="minus"></i></button>
            <input id="wpWeight" type="number" inputmode="decimal" step="0.5" min="0" placeholder="–" value="${esc(ex.weight)}">
            <button type="button" data-act="wplus" aria-label="Több"><i data-lucide="plus"></i></button>
          </div>
          <small>${ex.lastWeight != null ? `Legutóbb: ${esc(ex.lastWeight)} kg` : 'Opcionális – megjegyezzük a következő alkalomra'}</small>
        </div>` : ''}
        <button type="button" class="wp-primary wp-big" data-act="${allDone ? 'next' : 'setdone'}"><i data-lucide="${allDone ? 'arrow-right' : 'check'}"></i> ${btnLabel}</button>
        <div class="wp-nav">
          <button type="button" data-act="prev" ${S.idx === 0 ? 'disabled' : ''}><i data-lucide="chevron-left"></i> Előző</button>
          <button type="button" data-act="skip">Kihagyás <i data-lucide="skip-forward"></i></button>
        </div>
        <div class="wp-next-up">${next ? `Következő: <b>${esc(next.name)}</b> · ${esc(targetLabel(next))}` : 'Ez az utolsó gyakorlat'}</div>
      </div>`;
  };

  const restHTML = () => {
    const ex = S.exercises[S.restFrom];
    const upIdx = S.restNext != null ? S.restNext : S.restFrom;
    const up = S.exercises[upIdx];
    const upText = S.restNext != null
      ? `<b>${esc(up.name)}</b> · ${esc(targetLabel(up))}`
      : `<b>${esc(up.name)}</b> · ${up.done + 1}. ${setNoun(up)}`;
    const tip = S.restNext != null ? `<div class="wp-howto">${animHTML(up.name, 'small')}<div class="wp-tip"><i data-lucide="lightbulb"></i><span>${esc(tipFor(up.name))}</span></div></div>` : '';
    const w = up.weight !== '' ? ` · ${esc(up.weight)} kg` : '';
    return `
      <div class="wp-rest">
        <div class="wp-rest-badge"><i data-lucide="check-circle-2"></i> ${esc(ex.name)} · ${ex.done}. ${setNoun(ex)} kész</div>
        <div class="wp-rest-label">Pihenő</div>
        <div class="wp-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="54"/><circle class="fg" data-el="ring" cx="60" cy="60" r="54" stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="0"/></svg>
          <div class="wp-ring-time" data-el="rtime">${mmss(S.restTotal)}</div>
        </div>
        <div class="wp-rest-adjust">
          <button type="button" data-act="restminus">−15 mp</button>
          <button type="button" data-act="restplus">+15 mp</button>
        </div>
        <div class="wp-rest-next">Következik: ${upText}${w}</div>
        ${tip}
        <button type="button" class="wp-primary" data-act="skiprest"><i data-lucide="fast-forward"></i> Mehet tovább</button>
      </div>`;
  };

  const doneHTML = () => {
    const r = S.result;
    const goal = Number((FS.read(`profile_${user().email}`, {}) || {}).workoutGoal) || 3;
    const week = FS.weekWorkoutCount(user().email);
    const pips = Array.from({ length: Math.max(goal, week) }, (_, i) => `<i class="${i < week ? 'on' : ''}" style="--i:${i}"></i>`).join('');
    const log = (r.details || []).map(d => `<li><span>${esc(d.name)}</span><b>${d.sets} sorozat${d.weight != null ? ` · ${esc(d.weight)} kg` : ''}</b></li>`).join('');
    let groupLine = '';
    const g = S.shared ? groupCtx() : null;
    if (g) {
      const today = FS.todayISO();
      const names = Object.entries(g.summaries || {}).filter(([, s]) => s && s.public !== false && (s.workouts || []).some(w => w.date === today)).map(([e]) => (g.members.find(m => m.email === e) || {}).name).filter(Boolean);
      groupLine = `<div class="wp-group done"><i data-lucide="users"></i><div><b>${esc(g.name)}</b><small>${names.length ? `Ma edzett: ${names.map(esc).join(', ')}` : 'Az edzésedet látja a csoport'}</small></div></div>`;
    }
    return `
      <div class="wp-done">
        <div class="wp-trophy"><i data-lucide="trophy"></i></div>
        <h2>Edzés kész!</h2>
        <p>${esc(S.entry.name)} · mentve az előzményeidbe</p>
        <div class="wp-stats">
          <div><b data-count="${r.durationSec}" data-fmt="time">0:00</b><span>idő</span></div>
          <div><b data-count="${r.sets}">0</b><span>sorozat</span></div>
          <div><b data-count="${r.exercises}">0</b><span>gyakorlat</span></div>
        </div>
        ${log ? `<ul class="wp-log">${log}</ul>` : ''}
        <div class="wp-weekgoal"><div class="pips">${pips}</div><span>Heti edzések: <b>${week}</b> / ${goal}${week >= goal ? ' · heti cél teljesítve' : ''}</span></div>
        ${groupLine}
        <div class="wp-done-btns">
          <a class="wp-ghost" href="profile.html">Előzmények</a>
          <button type="button" class="wp-primary" data-act="close"><i data-lucide="check"></i> Kész</button>
        </div>
      </div>`;
  };

  const countUp = () => {
    const nodes = root.querySelectorAll('[data-count]');
    const dur = FS.reducedMotion() ? 0 : 1100;
    const t0 = performance.now();
    const step = (now) => {
      const p = dur ? Math.min(1, (now - t0) / dur) : 1;
      const e = 1 - Math.pow(1 - p, 3);
      nodes.forEach(n => {
        const v = Math.round(Number(n.dataset.count) * e);
        n.textContent = n.dataset.fmt === 'time' ? mmss(v) : v;
      });
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  // ---------- Folyamat ----------
  const startClock = () => {
    clearInterval(timers.clock);
    timers.clock = setInterval(() => { if (root && S && !el('clock').hidden) el('clock').textContent = mmss(elapsed()); }, 1000);
  };

  // Indítás: 3-2-1 visszaszámlálás bemelegítési tanáccsal
  const beginWorkout = (resumed) => {
    keepAwake();
    if (resumed) {
      S.startedAt = Date.now() - (S.resumeElapsed || 0) * 1000;
      startClock();
      goExercise(S.idx, 'next');
      speak(`Folytatjuk. ${S.exercises[S.idx].name}.`);
      return;
    }
    S.readyLeft = 3;
    render('ready', 'up');
    beep(660, .1);
    speak('Készülj! Kezdünk három, kettő, egy.');
    clearInterval(timers.ready);
    timers.ready = setInterval(() => {
      S.readyLeft--;
      if (S.readyLeft <= 0) { clearInterval(timers.ready); beep(1040, .35, .22); launchFirst(); return; }
      const n = el('rnum'); if (n) { n.textContent = S.readyLeft; n.classList.remove('tick'); void n.offsetWidth; n.classList.add('tick'); }
      beep(660, .1);
    }, 1000);
  };
  const launchFirst = () => {
    clearInterval(timers.ready);
    if (!S || S.phase !== 'ready') return;
    S.startedAt = Date.now();                       // az idő a tényleges edzésnél indul
    el('clock').textContent = '0:00';
    startClock();
    if (S.shared && shares()) {                     // közös edzés: jelezzük a csoportnak
      const me = user();
      if (S.joinEmail && S.joinEmail !== me.email) {
        const g = groupCtx();
        const target = g && (g.members.find(m => m.email === S.joinEmail) || {}).name;
        FS.postGroupSystem(me.email, `${me.name} csatlakozott ${target || 'a csoporttárs'} edzéséhez: ${S.entry.name}`, 'joinwo', { to: S.joinEmail });
      } else {
        FS.postGroupSystem(me.email, `${S.plan.title} – ${S.entry.name}`, 'start');
      }
      publishLive();
    }
    goExercise(0, 'next');
  };

  const goExercise = (i, anim) => {
    clearInterval(timers.rest);
    stopTx();
    S.idx = Math.max(0, Math.min(S.exercises.length - 1, i));
    S.tx = null;
    render('exercise', anim);
    const ex = S.exercises[S.idx];
    speak(`${ex.name}. ${spokenTarget(ex)}.`);
    publishLive();
  };

  const startRest = (fromIdx, nextIdx, seconds) => {
    S.restFrom = fromIdx;
    S.restNext = nextIdx;
    S.restTotal = seconds;
    S.restEnd = Date.now() + seconds * 1000;
    S.lastBeepSec = null;
    stopTx();
    render('rest', 'fade');
    speak(`Pihenő. ${seconds >= 60 ? Math.floor(seconds / 60) + ' perc ' + (seconds % 60 ? (seconds % 60) + ' másodperc' : '') : seconds + ' másodperc'}.`);
    clearInterval(timers.rest);
    timers.rest = setInterval(tickRest, 200);
    tickRest();
    publishLive();
  };

  const tickRest = () => {
    if (!S || S.phase !== 'rest') return;
    const remaining = Math.max(0, Math.ceil((S.restEnd - Date.now()) / 1000));
    const t = el('rtime'), ring = el('ring');
    if (t) t.textContent = mmss(remaining);
    if (ring) ring.style.strokeDashoffset = (RING_C * (1 - remaining / Math.max(1, S.restTotal))).toFixed(2);
    if (remaining > 0 && remaining <= 3 && S.lastBeepSec !== remaining) { S.lastBeepSec = remaining; beep(700, .09); vibrate(30); }
    if (remaining <= 0) endRest(true);
  };

  const endRest = (natural) => {
    clearInterval(timers.rest);
    if (natural) {
      beep(1040, .4, .25); vibrate([120, 60, 120]);
      const upIdx = S.restNext != null ? S.restNext : S.restFrom;
      const up = S.exercises[upIdx];
      const msg = S.restNext != null ? `${up.name} · ${targetLabel(up)}` : `${up.name} · ${up.done + 1}. ${setNoun(up)}`;
      speak(S.restNext != null ? `Vége a pihenőnek. Következik: ${up.name}.` : `Vége a pihenőnek. Mehet a ${up.done + 1}. ${setNoun(up)}.`);
      if (document.hidden && window.FitNotify) window.FitNotify.system({ id: 'rest-end', tag: 'rest-end', title: '⏱️ Vége a pihenőnek – mehet tovább!', body: msg, url: location.pathname.split('/').pop() + location.search });
    }
    if (S.restNext != null) goExercise(S.restNext, 'next');
    else goExercise(S.restFrom, 'fade');
  };

  // ---- Időzítő idő alapú gyakorlathoz ----
  const stopTx = () => { clearInterval(timers.tx); timers.tx = null; if (S && S.tx) S.tx.running = false; };
  const tickTx = () => {
    if (!S || !S.tx || !S.tx.running) return;
    const remaining = Math.max(0, Math.ceil((S.tx.endAt - Date.now()) / 1000));
    S.tx.remaining = remaining;
    const t = el('txtime'); if (t) t.textContent = mmss(remaining);
    if (remaining <= 0) {
      stopTx(); beep(1040, .5, .25); vibrate([200, 80, 200]);
      if (document.hidden && window.FitNotify) window.FitNotify.system({ id: 'timer-end', tag: 'timer-end', title: '⏱️ Letelt az idő!', body: S.exercises[S.idx].name, url: location.pathname.split('/').pop() + location.search });
      completeSet();
    }
  };
  const toggleTx = () => {
    const ex = S.exercises[S.idx];
    if (!S.tx) S.tx = { remaining: ex.seconds, running: false };
    if (S.tx.running) { stopTx(); S.tx.remaining = Math.max(0, Math.ceil((S.tx.endAt - Date.now()) / 1000)); }
    else {
      S.tx.running = true; S.tx.endAt = Date.now() + S.tx.remaining * 1000;
      clearInterval(timers.tx); timers.tx = setInterval(tickTx, 250);
      beep(880, .08); speak('Indul az időzítő.');
    }
    refreshTimerUI();
  };
  const refreshTimerUI = () => {
    const ex = S.exercises[S.idx];
    const old = root.querySelector('.wp-timer');
    if (!old) return;
    const tmp = document.createElement('div'); tmp.innerHTML = timerHTML(ex);
    old.replaceWith(tmp.firstElementChild);
    icons();
  };

  const completeSet = () => {
    const ex = S.exercises[S.idx];
    if (ex.done >= ex.sets) return;
    ex.done++;
    ex.skipped = false;
    S.pop = `${S.idx}:${ex.done - 1}`;
    beep(520, .07); vibrate(20);

    const exerciseFinished = ex.done >= ex.sets;
    const isLast = S.idx >= S.exercises.length - 1;
    if (exerciseFinished && isLast) { finish(); return; }

    if (exerciseFinished) {
      if (ex.rest > 0) startRest(S.idx, S.idx + 1, ex.rest);
      else goExercise(S.idx + 1, 'next');
    } else if (ex.rest > 0) {
      startRest(S.idx, null, ex.rest);
    } else {
      render('exercise', 'fade');
      publishLive();
    }
  };

  const finish = () => {
    stopTimers();
    releaseAwake();
    const done = doneSets();
    if (done === 0) { FS.toast('Nem rögzítettünk edzést – egy sorozat sem készült el.'); clearActive(); clearLive(); closeNow(); return; }

    const u = user();
    const durationSec = Math.max(1, elapsed());
    const doneEx = S.exercises.filter(e => e.done > 0);
    const rec = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name: `${S.plan.title} – ${S.entry.name}`,
      planId: S.planId, planTitle: S.plan.title, dayName: S.entry.day,
      date: new Date().toISOString(),
      durationSec, sets: done, totalSets: totalSets(), exercises: doneEx.length,
      details: doneEx.map(e => ({ name: e.name, sets: e.done, weight: e.weight !== '' ? Number(e.weight) : null }))
    };
    FS.addWorkout(u.email, rec, u.name);                     // előzmény + csoportértesítés + összesítő

    // Súlyok megjegyzése a következő alkalomra
    const weights = FS.read(weightsKey(), {});
    doneEx.forEach(e => { if (e.weight !== '' && !isNaN(Number(e.weight))) weights[e.key] = Number(e.weight); });
    FS.write(weightsKey(), weights);

    clearActive();
    S.result = rec;
    S.startedAt = 0;
    render('done', 'up');
    FS.confetti(110);
    beep(660, .15); setTimeout(() => beep(880, .15), 160); setTimeout(() => beep(1180, .3), 330);
    vibrate([60, 40, 60, 40, 120]);
    speak('Edzés kész! Szép munka!');
    window.dispatchEvent(new CustomEvent('fp:workout-saved', { detail: rec }));
  };

  // ---------- Bezárás ----------
  const closeNow = () => {
    stopTimers();
    clearAnims();
    releaseAwake();
    try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) { /* nem kritikus */ }
    if (!root) return;
    root.classList.remove('open');
    root.classList.add('closing');
    document.body.classList.remove('wp-lock');
    setTimeout(() => { if (root) root.classList.remove('closing'); }, 300);
    S = null;
    renderResumeBanner();
  };
  const requestClose = () => {
    if (!S) return;
    if ((S.phase === 'exercise' || S.phase === 'rest') && doneSets() > 0) {
      if (!confirm('Kilépsz az edzésből?\nAz eddigi haladás nem mentődik – a „Befejezés” gombbal elmentheted.')) return;
    }
    if (S.phase === 'exercise' || S.phase === 'rest' || S.phase === 'ready') { clearActive(); clearLive(); }
    closeNow();
  };

  // ---------- Eseménykezelés ----------
  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !S || b.tagName === 'SELECT') return;
    switch (b.dataset.act) {
      case 'close': requestClose(); break;
      case 'day':
        S.dayIndex = Number(b.dataset.day); loadDay(); S.shared = !!groupCtx(); render('intro', 'fade'); break;
      case 'start':
        if (b.disabled) return;
        S.shared = !!groupCtx();
        beginWorkout(false); break;
      case 'skipready': launchFirst(); break;
      case 'tsound': setPref('sound', prefs().sound === false); syncTools(); icons(); if (prefs().sound !== false) beep(660, .08); break;
      case 'tvoice': {
        const on = !prefs().voice; setPref('voice', on); syncTools(); icons();
        if (on) speak('Hangos vezetés bekapcsolva.'); else { try { window.speechSynthesis.cancel(); } catch (err) { /* nem kritikus */ } }
        break;
      }
      case 'tanim': setPref('anim', prefs().anim === false); syncTools(); icons(); if (S.phase === 'exercise' || S.phase === 'rest') { render(S.phase, 'fade'); } break;
      case 'setdone': completeSet(); break;
      case 'next': {
        const isLast = S.idx >= S.exercises.length - 1;
        if (isLast) finish(); else goExercise(S.idx + 1, 'next');
        break;
      }
      case 'dot': {
        const ex = S.exercises[S.idx];
        const i = Number(b.dataset.set);
        if (i === ex.done - 1) { ex.done--; render('exercise', 'fade'); publishLive(); }   // utolsó kész sorozat visszavonása
        else if (i === ex.done) completeSet();                                           // aktuális sorozat kész
        break;
      }
      case 'prev': goExercise(S.idx - 1, 'prev'); break;
      case 'skip': {
        const ex = S.exercises[S.idx];
        ex.skipped = true;
        if (S.idx >= S.exercises.length - 1) finish(); else goExercise(S.idx + 1, 'next');
        break;
      }
      case 'finishnow':
        if (confirm('Befejezed most az edzést? Az eddig elvégzett sorozatok mentésre kerülnek.')) finish();
        break;
      case 'wminus': case 'wplus': {
        const ex = S.exercises[S.idx];
        const cur = Number(ex.weight) || 0;
        const v = Math.max(0, cur + (b.dataset.act === 'wplus' ? 2.5 : -2.5));
        ex.weight = String(v);
        const inp = root.querySelector('#wpWeight'); if (inp) inp.value = ex.weight;
        persist();
        break;
      }
      case 'txtoggle': toggleTx(); break;
      case 'txreset': stopTx(); S.tx = null; refreshTimerUI(); break;
      case 'restminus': S.restEnd -= 15000; S.restTotal = Math.max(5, S.restTotal - 15); tickRest(); break;
      case 'restplus': S.restEnd += 15000; S.restTotal += 15; tickRest(); break;
      case 'skiprest': endRest(false); break;
      default: break;
    }
  }

  function onChange(e) {
    const t = e.target;
    if (t.matches('select[data-act="plan"]') && S && S.plans) {
      S.planId = t.value; S.plan = S.plans[t.value];
      localStorage.setItem('lastWorkoutPlan', t.value);
      const today = (new Date().getDay() + 6) % 7;
      S.dayIndex = Math.min(today, (S.plan.schedule || []).length - 1);
      loadDay(); S.shared = !!groupCtx(); render('intro', 'fade');
    }
  }
  function onInput(e) {
    if (e.target.id === 'wpWeight' && S && S.exercises[S.idx]) { S.exercises[S.idx].weight = e.target.value; persist(); }
  }

  // ---------- Folytatás-sáv ----------
  let banner = null;
  const renderResumeBanner = () => {
    if (banner) { banner.remove(); banner = null; }
    if (S) return;
    const r = getActive();
    if (!r) return;
    const plan = r.plans[r.a.planId];
    const entry = (plan.schedule || [])[r.a.dayIndex];
    if (!entry) { clearActive(); return; }
    const done = r.a.exercises.reduce((n, e) => n + (e.done || 0), 0);
    banner = document.createElement('div');
    banner.className = 'wp-resume';
    banner.innerHTML = `
      <div class="wp-resume-txt"><b>Megkezdett edzésed van</b><small>${esc(plan.title)} · ${esc(entry.name)} · ${done} sorozat kész</small></div>
      <button type="button" class="wp-resume-go">Folytatás</button>
      <button type="button" class="wp-resume-x" aria-label="Elvetés" title="Elvetés"><i data-lucide="x"></i></button>`;
    document.body.appendChild(banner);
    banner.querySelector('.wp-resume-go').addEventListener('click', () => api.resume());
    banner.querySelector('.wp-resume-x').addEventListener('click', () => {
      if (!confirm('Elveted a megkezdett edzést? A haladás elvész.')) return;
      clearActive(); banner.remove(); banner = null;
    });
    icons();
  };

  // ---------- Nyilvános API ----------
  const api = window.WorkoutPlayer = {
    open({ plan, planId, dayIndex, plans = null, joinEmail = null }) {
      if (!user() || !plan) return;
      build();
      stopTimers();
      if (banner) { banner.remove(); banner = null; }
      S = { plans, planId, plan, dayIndex: Math.max(0, Math.min(6, dayIndex || 0)), phase: 'intro', startedAt: 0, pop: null, shared: false, joinEmail };
      loadDay();
      S.shared = !!groupCtx();
      root.classList.remove('closing');
      root.classList.add('open');
      document.body.classList.add('wp-lock');
      render('intro', 'up');
    },
    resume() {
      const r = getActive();
      if (!r || !user()) return false;
      const { a, plans } = r;
      build();
      stopTimers();
      if (banner) { banner.remove(); banner = null; }
      S = { plans, planId: a.planId, plan: plans[a.planId], dayIndex: a.dayIndex, phase: 'intro', startedAt: 0, pop: null, shared: !!a.shared };
      loadDay();
      a.exercises.forEach((s, i) => { if (S.exercises[i]) Object.assign(S.exercises[i], { done: Math.min(S.exercises[i].sets, s.done || 0), weight: s.weight || '', skipped: !!s.skipped }); });
      S.idx = Math.max(0, Math.min(S.exercises.length - 1, a.idx || 0));
      S.resumeElapsed = a.elapsed || 0;
      root.classList.remove('closing');
      root.classList.add('open');
      document.body.classList.add('wp-lock');
      beginWorkout(true);
      return true;
    },
    close: closeNow,
    hasActive: () => !!getActive()
  };

  window.addEventListener('beforeunload', () => { if (S && S.startedAt) persist(); });
  const initBanner = () => { if (user() && !/login\.html/.test(location.pathname)) renderResumeBanner(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBanner); else initBanner();
})();
