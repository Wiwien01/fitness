// ==========================================
// KALÓRIASZÁMÍTÓ (közös segédfüggvény – profil és kalória oldal használja)
// Mifflin–St Jeor képlet + aktivitási szorzó + cél szerinti korrekció
// ==========================================
window.FitCalc = (() => {
  const ACTIVITY = {
    sedentary: { factor: 1.2,   label: 'Ülő életmód, alig mozgás' },
    light:     { factor: 1.375, label: 'Könnyű aktivitás (heti 1–3 edzés)' },
    moderate:  { factor: 1.55,  label: 'Mérsékelt aktivitás (heti 3–5 edzés)' },
    high:      { factor: 1.725, label: 'Magas aktivitás (heti 6–7 edzés)' },
    athlete:   { factor: 1.9,   label: 'Nagyon magas (napi kétszeri edzés / fizikai munka)' }
  };

  // Célonkénti kalóriakorrekció és fehérjeigény (g / testtömeg-kg)
  const GOALS = {
    'Izomtömeg-növelés':        { pct: 0.10,  protein: 1.8 },
    'Testsúlycsökkentés':       { pct: -0.20, protein: 2.0 },
    'Erőnövelés':               { pct: 0.05,  protein: 1.8 },
    'Állóképesség fejlesztése': { pct: 0,     protein: 1.4 },
    'Általános fittség':        { pct: 0,     protein: 1.6 }
  };

  const autoActivity = (workoutsPerWeek) => {
    const w = Number(workoutsPerWeek) || 0;
    if (w <= 1) return 'sedentary';
    if (w <= 3) return 'light';
    if (w <= 5) return 'moderate';
    return 'high';
  };

  // p: { weight, height, age, sex ('male'|'female'), activity ('auto'|kulcs), workoutGoal, goal, targetWeight }
  const compute = (p) => {
    const weight = Number(p.weight);
    const height = Number(p.height);
    const age = Number(p.age);
    const sex = p.sex;
    if (!(weight > 0 && height > 0 && age >= 14 && age <= 100)) return null;
    if (sex !== 'male' && sex !== 'female') return null;

    const notes = [];
    const bmi = weight / ((height / 100) ** 2);
    const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'male' ? 5 : -161);
    const activityKey = ACTIVITY[p.activity] ? p.activity : autoActivity(p.workoutGoal);
    const tdee = bmr * ACTIVITY[activityKey].factor;

    const goalName = GOALS[p.goal] ? p.goal : 'Általános fittség';
    const cfg = GOALS[goalName];
    const target = Number(p.targetWeight) || 0;
    let pct = cfg.pct;

    if (age < 18) {
      notes.push('18 év alatt a számítás csak tájékoztató jellegű, érdemes orvossal vagy dietetikussal egyeztetni.');
    }

    if (goalName === 'Testsúlycsökkentés') {
      if (bmi < 18.5) {
        pct = 0;
        notes.push('A BMI-d már az alacsony tartományban van, ezért fogyókúra helyett fenntartó kalóriát javasolunk.');
      } else if (target && target >= weight - 0.4) {
        pct = 0;
        notes.push('A céltestsúlyod nem alacsonyabb a jelenleginél, ezért fenntartó kalóriát javasolunk. Fogyáshoz állíts be alacsonyabb céltestsúlyt.');
      } else if (target && weight - target <= 5) {
        pct = -0.15; // közel a célhoz kíméletesebb deficit
      }
    }
    if (goalName === 'Izomtömeg-növelés' && target && target < weight - 1) {
      pct = 0;
      notes.push('A céltestsúlyod alacsonyabb a jelenleginél, ezért tömegnövelő többlet helyett fenntartó kalóriát javasolunk.');
    }

    let kcal = tdee * (1 + pct);
    const minKcal = sex === 'male' ? 1500 : 1200;
    if (kcal < minKcal) {
      kcal = minKcal;
      notes.push(`A javaslat a biztonsági alsó határra (${minKcal} kcal) lett korlátozva.`);
    }
    kcal = Math.round(kcal / 50) * 50;

    // Becsült heti változás (kb. 7700 kcal ≈ 1 kg testsúly) és idő a célig
    const weeklyKg = (kcal - tdee) * 7 / 7700;
    let weeks = null;
    if (target && Math.abs(weeklyKg) >= 0.05) {
      const need = target - weight;
      if (need * weeklyKg > 0) weeks = Math.ceil(Math.abs(need / weeklyKg));
    }

    // Makrók: fehérje testsúly alapján, zsír a kalória 25%-a (min. 0,6 g/kg), a maradék szénhidrát
    const protein = Math.round(cfg.protein * weight);
    const fat = Math.max(Math.round(kcal * 0.25 / 9), Math.round(0.6 * weight));
    const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));

    return {
      bmr: Math.round(bmr),
      tdee: Math.round(tdee),
      activityKey,
      activityLabel: ACTIVITY[activityKey].label,
      goalName,
      adjustPct: pct,
      kcal,
      weeklyKg,
      weeks,
      protein,
      carbs,
      fat,
      bmi,
      notes
    };
  };

  return { compute, autoActivity, ACTIVITY, GOALS };
})();

// ==========================================
// KÖZÖS SEGÉDFÜGGVÉNYEK (kalória-streak, edzéselőzmények, csoport-tároló, toast, konfetti)
// Az edzéslejátszó (workout-player.js) és az oldalak is ezt használják.
// ==========================================
window.FitShared = (() => {
  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromISO = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayISO = () => toISO(new Date());
  const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
  const weekStart = (iso = todayISO()) => { const d = fromISO(iso); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return toISO(d); };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = (key, fallback) => {
    try { const v = JSON.parse(localStorage.getItem(key)); return v === null || v === undefined ? fallback : v; }
    catch (e) { return fallback; }
  };
  const write = (key, val) => localStorage.setItem(key, JSON.stringify(val));
  const currentUser = () => read('currentUser', null);

  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---------- Toast ----------
  const toast = (msg) => {
    let el = document.getElementById('fpToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fpToast';
      el.className = 'fp-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2800);
  };

  // ---------- Konfetti ----------
  const confetti = (count = 70) => {
    if (reducedMotion()) return;
    const wrap = document.createElement('div');
    wrap.className = 'fp-confetti';
    wrap.setAttribute('aria-hidden', 'true');
    const colors = ['#22c55e', '#86efac', '#facc15', '#38bdf8', '#f472b6', '#fb923c'];
    for (let i = 0; i < count; i++) {
      const s = document.createElement('span');
      s.style.setProperty('--x', (Math.random() * 100) + 'vw');
      s.style.setProperty('--dx', (Math.random() * 200 - 100) + 'px');
      s.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
      s.style.setProperty('--d', (Math.random() * 0.6) + 's');
      s.style.setProperty('--t', (2 + Math.random() * 1.5) + 's');
      s.style.width = (6 + Math.random() * 6) + 'px';
      s.style.height = (8 + Math.random() * 8) + 'px';
      s.style.background = colors[i % colors.length];
      wrap.appendChild(s);
    }
    document.body.appendChild(wrap);
    setTimeout(() => wrap.remove(), 4200);
  };

  // ---------- Kalória-streak ----------
  // Egy nap akkor számít, ha legalább egy étel rögzítve van rá.
  const MILESTONES = [3, 7, 14, 30, 60, 100];
  const foodDays = (email) => new Set(read(`calories_${email}`, []).map(f => f.date).filter(Boolean));
  const calcStreak = (daySet, today = todayISO()) => {
    const loggedToday = daySet.has(today);
    let cur = 0;
    let cursor = loggedToday ? today : addDays(today, -1);
    while (daySet.has(cursor)) { cur++; cursor = addDays(cursor, -1); }
    let best = 0, run = 0, prev = null;
    [...daySet].sort().forEach(d => {
      run = (prev && addDays(prev, 1) === d) ? run + 1 : 1;
      if (run > best) best = run;
      prev = d;
    });
    return { current: cur, best, loggedToday, atRisk: !loggedToday && cur > 0, total: daySet.size };
  };

  // ---------- Edzéselőzmények ----------
  const isRestDay = (entry) => !entry || /pihenő|^séta/i.test(String(entry.name || ''));
  const workoutHistory = (email) => read(`workoutHistory_${email}`, []);
  const workoutDay = (item) => {
    const d = item && (item.date || item.completedAt);
    if (!d) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    const dt = new Date(d);
    return isNaN(dt) ? null : toISO(dt);
  };
  const weekWorkoutCount = (email) => {
    const ws = weekStart();
    return workoutHistory(email).filter(w => { const d = workoutDay(w); return d && d >= ws; }).length;
  };
  const publicProfile = (email) => {
    const s = read(`profileSettings_${email}`, {});
    return s.publicProfile !== false;
  };

  // ---------- Csoport-tároló ----------
  // A csoportok egy közös kulcs alatt (fp_groups) élnek, így ugyanazon a böngészőn belül
  // több fiók is ugyanabba a csoportba léphet (meghívókóddal), és látja egymás eredményeit.
  // Szerver nélkül ennél tovább nem lehet megosztani – az adatmodell viszont készen áll egy backendre.
  const GROUPS_KEY = 'fp_groups';
  const PUBLIC_GROUPS = [
    { id: 'pub_sulyemelok', code: 'SULY24', name: 'Súlyemelők Klubja', planId: '1', desc: 'Közös Push - Pull - Leg edzések.',
      demo: ['Kiss Bence', 'Nagy Réka', 'Tóth Márk', 'Szabó Lilla', 'Horváth Dániel', 'Farkas Anna', 'Kovács Gergő'],
      chat: [['Kiss Bence', 'Sziasztok! Ma Push nap, ki jön? 💪'], ['Szabó Lilla', 'Én már túl vagyok rajta, fekvenyomásban új csúcs 🔥']] },
    { id: 'pub_reggeli', code: 'REGG24', name: 'Reggeli Harcosok', planId: '5', desc: 'Korai kelők közös Full Body edzése.',
      demo: ['Varga Zsófi', 'Molnár Péter', 'Balogh Eszter', 'Papp Levente'],
      chat: [['Molnár Péter', 'Reggel 6-kor a teremben, aki bírja 😄']] }
  ];
  const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
  const makeCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  };
  const newGroupId = () => 'g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const allGroups = () => read(GROUPS_KEY, {});
  const saveAllGroups = (g) => write(GROUPS_KEY, g);
  const saveGroup = (g) => {
    const a = allGroups(); a[g.id] = g; saveAllGroups(a);
    if (window.FitSync) window.FitSync.queueGroup(g.id);      // szerveres módban a háttérben feltöltjük
  };
  const setUserGroup = (email, id) => write(`userGroup_${email}`, { groupId: id });
  const clearUserGroup = (email) => localStorage.removeItem(`userGroup_${email}`);

  const ensurePublic = (pub, groups) => {
    if (!groups[pub.id]) {
      const base = Date.now() - 86400000 * 3;
      groups[pub.id] = {
        id: pub.id, code: pub.code, public: true, name: pub.name, desc: pub.desc, planId: pub.planId,
        createdAt: new Date(base).toISOString(), weeklyGoal: null, cheers: [],
        members: pub.demo.map(n => ({ name: n, email: 'demo:' + slug(n), role: 'member', demo: true })),
        messages: pub.chat.map(([author, text], i) => ({ author, email: 'demo:' + slug(author), text, ts: new Date(base + i * 3600000).toISOString() }))
      };
    }
    return groups[pub.id];
  };

  const groupForUser = (email) => {
    const raw = read(`userGroup_${email}`, null);
    if (!raw) return null;
    const groups = allGroups();
    if (raw.groupId) {
      const g = groups[raw.groupId];
      if (g) {
        // Eltávolított tag már nem látja a csoportot (a saját létrehozás/csatlakozás előtt a tagság biztosan megvan)
        if (Array.isArray(g.members) && g.members.length && !g.members.some(m => m.email === email)) { clearUserGroup(email); return null; }
        return g;
      }
      clearUserGroup(email);
      return null;
    }
    // Régi (csak a saját böngészőben tárolt) csoport átemelése a közös tárolóba
    if (raw.members) {
      const pub = PUBLIC_GROUPS.find(p => p.name === raw.name);
      let g;
      if (pub) {
        g = ensurePublic(pub, groups);
        if (!g.members.some(m => m.email === email)) {
          const me = raw.members.find(m => m.email === email) || { name: email, email };
          g.members.push({ name: me.name, email, role: 'member', joinedAt: new Date().toISOString() });
        }
      } else {
        g = { id: newGroupId(), code: makeCode(), createdAt: new Date().toISOString(), weeklyGoal: null, cheers: [],
          name: raw.name, desc: raw.desc || '', planId: raw.planId, members: raw.members, messages: raw.messages || [] };
        groups[g.id] = g;
      }
      saveAllGroups(groups);
      setUserGroup(email, g.id);
      return g;
    }
    return null;
  };

  const postGroupSystem = (email, text, kind = 'info', extra = {}) => {
    const g = groupForUser(email);
    if (!g) return;
    const u = read('currentUser', null);
    g.messages = g.messages || [];
    g.messages.push(Object.assign({ system: true, kind, author: 'Rendszer', actor: email, actorName: u && u.email === email ? u.name : '', text, ts: new Date().toISOString() }, extra));
    saveGroup(g);
  };

  // ---------- Csoport: saját összesítő és „most edz” jelzés ----------
  // A többi tag eszközén nem látszanak a saját LocalStorage-adataim, ezért a csoport dokumentumba
  // egy kis összesítőt (edzések, naplózott napok) teszek – csak ha a profilom nyilvános.
  let summaryTimer = null;
  const buildSummary = (email) => {
    const cutoff = addDays(todayISO(), -60);
    const kcal = {};
    const kcutoff = addDays(todayISO(), -14);
    read(`calories_${email}`, []).forEach(f => { if (f.date && f.date >= kcutoff) kcal[f.date] = (kcal[f.date] || 0) + (Number(f.calories) || 0); });
    const shareCal = (read(`profileSettings_${email}`, {}) || {}).shareCalories !== false;
    return {
      updatedAt: new Date().toISOString(),
      public: publicProfile(email),
      workouts: workoutHistory(email).map(w => ({ id: w.id, date: workoutDay(w), ts: w.date, name: w.name, sets: Number(w.sets) || 0, minutes: Math.round((Number(w.durationSec) || 0) / 60) }))
        .filter(w => w.date && w.date >= cutoff),
      foodDays: [...foodDays(email)].filter(d => d >= cutoff),
      kcal: shareCal ? kcal : null,
      kcalTarget: shareCal ? (Number(localStorage.getItem(`calorieTarget_${email}`)) || 2100) : null
    };
  };
  const publishSummary = (email) => {
    const g = groupForUser(email);
    if (!g) return;
    const next = buildSummary(email);
    const prev = (g.summaries || {})[email];
    const sig = (x) => x ? JSON.stringify([x.public, x.workouts, x.foodDays, x.kcal, x.kcalTarget]) : '';
    if (prev && sig(prev) === sig(next)) return;
    g.summaries = Object.assign({}, g.summaries, { [email]: next });
    saveGroup(g);
  };
  const publishSummaryLater = (email) => { clearTimeout(summaryTimer); summaryTimer = setTimeout(() => publishSummary(email), 600); };

  // „Most edz” jelzés: a csoporttársak látják, ki van éppen edzésen és hol tart
  const setLive = (email, info) => {
    const g = groupForUser(email);
    if (!g) return false;
    const u = read('currentUser', null);
    g.live = Object.assign({}, g.live);
    g.live[email] = info
      ? Object.assign({ name: u ? u.name : email, startedAt: new Date().toISOString() }, (g.live[email] && !g.live[email].ended) ? { startedAt: g.live[email].startedAt } : {}, info, { updatedAt: new Date().toISOString() })
      : { name: u ? u.name : email, ended: true, updatedAt: new Date().toISOString() };
    saveGroup(g);
    return true;
  };

  // ---------- Edzés mentése ----------
  const addWorkout = (email, rec, userName) => {
    const list = workoutHistory(email);
    list.push(rec);
    write(`workoutHistory_${email}`, list);
    if (userName && publicProfile(email)) {
      postGroupSystem(email, `${rec.name} · ${rec.sets} sorozat, ${Math.max(1, Math.round(rec.durationSec / 60))} perc`, 'finish');
    }
    setLive(email, null);
    publishSummary(email);
  };

  return {
    pad, toISO, fromISO, todayISO, addDays, weekStart, esc, read, write, currentUser, reducedMotion,
    toast, confetti, MILESTONES, foodDays, calcStreak,
    isRestDay, workoutHistory, workoutDay, weekWorkoutCount, publicProfile, addWorkout,
    PUBLIC_GROUPS, slug, makeCode, newGroupId, allGroups, saveAllGroups, saveGroup,
    setUserGroup, clearUserGroup, ensurePublic, groupForUser, postGroupSystem,
    publishSummary, publishSummaryLater, setLive, buildSummary, getAllPlans: null
  };
})();

// Bármilyen helyi változásnál (kalória, edzés, profil-láthatóság) frissítjük a csoportnak szánt összesítőt
window.addEventListener('fp:local-change', (e) => {
  const k = (e.detail && e.detail.key) || '';
  const u = window.FitShared && window.FitShared.currentUser();
  if (u && (k === `calories_${u.email}` || k === `calorieTarget_${u.email}` || k === `workoutHistory_${u.email}` || k === `profileSettings_${u.email}`)) window.FitShared.publishSummaryLater(u.email);
});

document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) {
    lucide.createIcons();
  }

  // ==========================================
  // 1. MUNKAMENET ÉS AUTHENTIKÁCIÓ KEZELÉSE
  // ==========================================
  const currentUser = JSON.parse(localStorage.getItem('currentUser'));
  const isLoginPage = window.location.pathname.includes('login.html');

  if (!currentUser && !isLoginPage) {
    window.location.href = 'login.html';
    return;
  }

  if (currentUser) {
    document.querySelectorAll('.user-name').forEach(el => el.textContent = currentUser.name);

    const nameParts = currentUser.name.trim().split(' ');
    let initials = nameParts.length >= 2 
      ? nameParts[0][0] + nameParts[nameParts.length - 1][0] 
      : (nameParts[0][0] || '');
    
    document.querySelectorAll('.avatar').forEach(el => el.textContent = initials.toUpperCase());
  }

  document.querySelectorAll('.logout-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      if (window.FitSync) { try { await window.FitSync.logout(); } catch (err) { /* nem akadályozhatja a kilépést */ } }
      localStorage.removeItem('currentUser');
      window.location.href = 'login.html';
    });
  });

  // ==========================================
  // 2. BEJELENTKEZÉS ÉS REGISZTRÁCIÓ FORMOK
  // ==========================================
  const tabLoginBtn = document.getElementById('tabLoginBtn');
  const tabRegisterBtn = document.getElementById('tabRegisterBtn');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');

  if (tabLoginBtn && tabRegisterBtn && loginForm && registerForm) {
    tabLoginBtn.addEventListener('click', () => {
      tabLoginBtn.classList.add('active');
      tabRegisterBtn.classList.remove('active');
      loginForm.classList.add('active');
      registerForm.classList.remove('active');
    });

    tabRegisterBtn.addEventListener('click', () => {
      tabRegisterBtn.classList.add('active');
      tabLoginBtn.classList.remove('active');
      registerForm.classList.add('active');
      loginForm.classList.remove('active');
    });

    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('reg-name').value.trim();
      const email = document.getElementById('reg-email').value.trim().toLowerCase();
      const password = document.getElementById('reg-password').value;

      if (password.length < 8) {
        alert('A jelszó legalább 8 karakter legyen.');
        return;
      }

      // Szerveres mód: a fiók az adatbázisba kerül (a jelszó hash-elve, nem marad a böngészőben)
      const sync = window.FitSync;
      if (sync && await sync.available()) {
        const btn = registerForm.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        const r = await sync.register(name, email, password);
        if (!r.ok) { if (btn) btn.disabled = false; alert(r.error || 'A regisztráció nem sikerült.'); return; }
        await sync.bootstrap();
        alert('Sikeres regisztráció!');
        window.location.href = 'index.html';
        return;
      }

      const users = JSON.parse(localStorage.getItem('users')) || [];
      if (users.some(u => u.email === email)) {
        alert('Ezzel az e-mail címmel már regisztráltak!');
        return;
      }

      const newUser = { name, email, password };
      users.push(newUser);
      localStorage.setItem('users', JSON.stringify(users));
      localStorage.setItem('currentUser', JSON.stringify({ name: newUser.name, email: newUser.email }));

      alert('Sikeres regisztráció!');
      window.location.href = 'index.html';
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value.trim().toLowerCase();
      const password = document.getElementById('login-password').value;

      const sync = window.FitSync;
      if (sync && await sync.available()) {
        const btn = loginForm.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        let r = await sync.login(email, password);
        if (!r.ok && r.status === 401) {
          // Régi, csak helyben létrehozott fiók: automatikusan átemeljük a szerverre (az adatai is feltöltődnek)
          const local = (JSON.parse(localStorage.getItem('users')) || []).find(u => u.email === email && u.password === password);
          if (local) r = await sync.register(local.name, email, password);
        }
        if (!r.ok) { if (btn) btn.disabled = false; alert(r.error || 'Helytelen e-mail cím vagy jelszó!'); return; }
        await sync.bootstrap();
        window.location.href = 'index.html';
        return;
      }

      const users = JSON.parse(localStorage.getItem('users')) || [];
      const user = users.find(u => u.email === email && u.password === password);

      if (!user) {
        alert('Helytelen e-mail cím vagy jelszó!');
        return;
      }

      localStorage.setItem('currentUser', JSON.stringify({ name: user.name, email: user.email }));
      window.location.href = 'index.html';
    });
  }

  // ==========================================
  // 3. KALÓRIA, MAKRÓ, RECEPT ÉS VÍZ NYOMONKÖVETÉS
  // ==========================================
  const foodList = document.getElementById('foodList');
  const openFoodModalBtn = document.getElementById('openFoodModalBtn');
  const closeFoodModalBtn = document.getElementById('closeFoodModalBtn');
  const foodModal = document.getElementById('foodModal');
  const addFoodForm = document.getElementById('addFoodForm');
  const editTargetBtn = document.getElementById('editTargetBtn');

  if (foodList && currentUser) {
    const email = currentUser.email;
    const foodStorageKey = `calories_${email}`;
    const targetStorageKey = `calorieTarget_${email}`;
    const recipeStorageKey = `customRecipes_${email}`;
    const waterStorageKey = `water_${email}`;
    const macroStorageKey = `macroTargets_${email}`;
    const WATER_GOAL = 2500;
    const WATER_STEP = 250;
    const MEALS = ['Reggeli', 'Ebéd', 'Uzsonna', 'Vacsora'];
    const defaultImg = 'https://images.unsplash.com/photo-1498837167922-ddd27525d352?q=80&w=200&auto=format&fit=crop';

    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const pad = (n) => String(n).padStart(2, '0');
    const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const todayISO = () => toISO(new Date());
    const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const fromISO = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

    let selectedDate = todayISO();
    let recipeFilter = 'Mind';
    let recipeQuery = '';

    // ---------- Adattárolás ----------
    const getTarget = () => Number(localStorage.getItem(targetStorageKey)) || 2100;
    const getAllFoods = () => JSON.parse(localStorage.getItem(foodStorageKey)) || [];
    const saveAllFoods = (arr) => localStorage.setItem(foodStorageKey, JSON.stringify(arr));
    const getCustomRecipes = () => JSON.parse(localStorage.getItem(recipeStorageKey)) || [];
    const saveCustomRecipes = (arr) => localStorage.setItem(recipeStorageKey, JSON.stringify(arr));
    const getWaterData = () => JSON.parse(localStorage.getItem(waterStorageKey)) || {};
    const getWater = () => Number(getWaterData()[selectedDate]) || 0;
    const setWater = (ml) => {
      const data = getWaterData();
      data[selectedDate] = Math.max(0, ml);
      localStorage.setItem(waterStorageKey, JSON.stringify(data));
    };

    // Régi (dátum nélküli) bejegyzések átvétele a mai napra
    (() => {
      const all = getAllFoods();
      let changed = false;
      all.forEach(f => {
        if (!f.date) { f.date = todayISO(); changed = true; }
        if (!f.id) { f.id = newId(); changed = true; }
      });
      if (changed) saveAllFoods(all);
    })();

    const getFoods = () => getAllFoods().filter(f => f.date === selectedDate);

    // ---------- Előre beállított receptek (1 adag) ----------
    const presetRecipes = [
      { id: 'p1', emoji: '🥣', name: 'Zabkása banánnal és mogyoróvajjal', category: 'Reggeli', calories: 420, protein: 16, carbs: 58, fat: 14, time: '10 perc', ingredients: '60 g zabpehely, 2 dl tej, 1 banán, 1 evőkanál mogyoróvaj' },
      { id: 'p2', emoji: '🍳', name: 'Rántotta teljes kiőrlésű pirítóssal', category: 'Reggeli', calories: 380, protein: 24, carbs: 20, fat: 22, time: '10 perc', ingredients: '3 tojás, 1 szelet teljes kiőrlésű kenyér, 1 tk olaj, paradicsom' },
      { id: 'p3', emoji: '🥛', name: 'Görög joghurt gyümölccsel és granolával', category: 'Reggeli', calories: 310, protein: 20, carbs: 38, fat: 8, time: '3 perc', ingredients: '200 g görög joghurt, 80 g bogyós gyümölcs, 25 g granola' },
      { id: 'p4', emoji: '🥞', name: 'Protein palacsinta', category: 'Reggeli', calories: 350, protein: 28, carbs: 40, fat: 8, time: '15 perc', ingredients: '40 g zabliszt, 1 tojás, 1 kanál fehérjepor, 1 dl tej, áfonya' },
      { id: 'p5', emoji: '🍗', name: 'Csirkemell rizzsel és brokkolival', category: 'Ebéd', calories: 520, protein: 48, carbs: 58, fat: 8, time: '25 perc', ingredients: '150 g csirkemell, 70 g száraz rizs, 150 g brokkoli, 1 tk olívaolaj' },
      { id: 'p6', emoji: '🍝', name: 'Tonhalas fullkorn tészta', category: 'Ebéd', calories: 560, protein: 38, carbs: 68, fat: 14, time: '20 perc', ingredients: '80 g fullkorn tészta, 1 doboz tonhal, paradicsomszósz, olívabogyó' },
      { id: 'p7', emoji: '🍲', name: 'Gulyásleves', category: 'Ebéd', calories: 380, protein: 26, carbs: 24, fat: 18, time: '60 perc', ingredients: '120 g marhahús, burgonya, sárgarépa, paprika, hagyma' },
      { id: 'p8', emoji: '🍗', name: 'Sült csirkecomb sült zöldségekkel', category: 'Ebéd', calories: 610, protein: 42, carbs: 34, fat: 32, time: '45 perc', ingredients: '1 csirkecomb, 200 g sütőben sült zöldség, fűszerek' },
      { id: 'p9', emoji: '🥗', name: 'Quinoa saláta csicseriborsóval', category: 'Ebéd', calories: 450, protein: 16, carbs: 62, fat: 15, time: '20 perc', ingredients: '60 g quinoa, 100 g csicseriborsó, uborka, paradicsom, citromlé, olaj' },
      { id: 'p10', emoji: '🫘', name: 'Lencsefőzelék tojással', category: 'Ebéd', calories: 390, protein: 24, carbs: 50, fat: 10, time: '30 perc', ingredients: '80 g lencse, 1 tojás, hagyma, fokhagyma, liszt, ecet' },
      { id: 'p11', emoji: '🧀', name: 'Túró gyümölccsel', category: 'Uzsonna', calories: 220, protein: 24, carbs: 18, fat: 5, time: '2 perc', ingredients: '200 g félzsíros túró, 100 g gyümölcs, fahéj' },
      { id: 'p12', emoji: '🥤', name: 'Protein shake banánnal', category: 'Uzsonna', calories: 250, protein: 30, carbs: 24, fat: 4, time: '2 perc', ingredients: '1 kanál fehérjepor, 1 banán, 2 dl víz vagy mandulatej' },
      { id: 'p13', emoji: '🥜', name: 'Mandula (30 g)', category: 'Uzsonna', calories: 175, protein: 6, carbs: 6, fat: 15, time: '1 perc', ingredients: '30 g natúr mandula' },
      { id: 'p14', emoji: '🍙', name: 'Rizs sütemény avokádóval', category: 'Uzsonna', calories: 230, protein: 5, carbs: 24, fat: 13, time: '5 perc', ingredients: '2 rizs sütemény, fél avokádó, só, citrom' },
      { id: 'p15', emoji: '🐟', name: 'Sült lazac édesburgonyával', category: 'Vacsora', calories: 580, protein: 38, carbs: 42, fat: 26, time: '30 perc', ingredients: '150 g lazacfilé, 200 g édesburgonya, spárga, citrom' },
      { id: 'p16', emoji: '🍳', name: 'Zöldséges omlett', category: 'Vacsora', calories: 340, protein: 24, carbs: 10, fat: 23, time: '12 perc', ingredients: '3 tojás, paprika, gomba, spenót, 30 g sajt' },
      { id: 'p17', emoji: '🦃', name: 'Pulykamell cukkini tésztával', category: 'Vacsora', calories: 420, protein: 44, carbs: 28, fat: 14, time: '25 perc', ingredients: '150 g pulykamell, 1 nagy cukkini, paradicsomszósz, parmezán' },
      { id: 'p18', emoji: '🥙', name: 'Csirkés wrap salátával', category: 'Vacsora', calories: 450, protein: 34, carbs: 42, fat: 16, time: '15 perc', ingredients: '1 teljes kiőrlésű tortilla, 100 g csirkemell, saláta, joghurtos öntet' }
    ];
    const getAllRecipes = () => [...presetRecipes, ...getCustomRecipes()];

    // ---------- Dátum navigáció ----------
    const formatDateLabel = (iso) => {
      const today = todayISO();
      const yest = toISO(new Date(Date.now() - 86400000));
      if (iso === today) return 'Ma';
      if (iso === yest) return 'Tegnap';
      return fromISO(iso).toLocaleDateString('hu-HU', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
    };

    const shiftDate = (days) => {
      const d = fromISO(selectedDate);
      d.setDate(d.getDate() + days);
      const iso = toISO(d);
      if (iso > todayISO()) return;
      selectedDate = iso;
      renderAll();
    };

    // ---------- Megjelenítés ----------
    const renderFoods = () => {
      const foods = getFoods();
      const dailyTarget = getTarget();
      foodList.innerHTML = '';

      let totalCalories = 0, totalProtein = 0, totalCarbs = 0, totalFat = 0;
      foods.forEach(item => {
        totalCalories += Number(item.calories);
        totalProtein += Number(item.protein || 0);
        totalCarbs += Number(item.carbs || 0);
        totalFat += Number(item.fat || 0);
      });

      if (foods.length === 0) {
        foodList.innerHTML = `<p class="empty-msg">Erre a napra még nem rögzítettél ételt.</p>`;
      } else {
        MEALS.forEach(meal => {
          const items = foods.filter(f => f.category === meal);
          if (!items.length) return;
          const sum = items.reduce((a, f) => a + Number(f.calories), 0);

          const head = document.createElement('div');
          head.className = 'meal-head';
          head.innerHTML = `<span>${meal}</span><span>${sum} kcal</span>`;
          foodList.appendChild(head);

          items.forEach(item => {
            const visual = item.emoji
              ? `<div class="food-img food-emoji">${esc(item.emoji)}</div>`
              : `<img src="${esc(item.image && item.image.trim() ? item.image : defaultImg)}" alt="${esc(item.name)}" class="food-img" onerror="this.src='${defaultImg}'">`;
            const macros = (Number(item.protein) || Number(item.carbs) || Number(item.fat))
              ? `| P: ${item.protein}g C: ${item.carbs}g F: ${item.fat}g` : '';
            const el = document.createElement('div');
            el.className = 'group-item';
            el.innerHTML = `
              <div class="food-card">
                ${visual}
                <div class="group-meta">
                  <h3>${esc(item.name)}</h3>
                  <p>${esc(item.calories)} kcal ${macros}</p>
                </div>
              </div>
              <button class="btn-join btn-danger delete-food-btn" data-id="${esc(item.id)}">
                Törlés
              </button>`;
            foodList.appendChild(el);
          });
        });
      }

      const remaining = dailyTarget - totalCalories;
      $('calorieTarget').textContent = `Napi kalóriakeret: ${dailyTarget.toLocaleString()} kcal`;
      $('calorieStats').textContent = remaining >= 0
        ? `Eddig bevíve: ${totalCalories.toLocaleString()} kcal | Megmaradt: ${remaining.toLocaleString()} kcal`
        : `Eddig bevíve: ${totalCalories.toLocaleString()} kcal | Túllépted: ${Math.abs(remaining).toLocaleString()} kcal`;

      const bar = $('calorieProgress');
      if (bar) {
        const pct = Math.min(100, Math.round(totalCalories / dailyTarget * 100));
        bar.style.width = pct + '%';
        bar.classList.toggle('over', remaining < 0);
        $('calorieProgressLabel').textContent = `${Math.round(totalCalories / dailyTarget * 100)}%`;
      }

      // Makrók: gramm + a kalóriából való arány
      // Ha a profilban kiszámolt, aktuális makrócélok vannak, megmutatjuk a "bevitt / cél" értéket
      const macroGoals = (() => {
        try {
          const m = JSON.parse(localStorage.getItem(macroStorageKey));
          return m && Number(m.kcal) === dailyTarget ? m : null;
        } catch (err) { return null; }
      })();
      const withGoal = (val, goal) => goal ? `${val} / ${goal} g` : `${val} g`;
      $('totalProtein').textContent = withGoal(totalProtein, macroGoals && macroGoals.protein);
      $('totalCarbs').textContent = withGoal(totalCarbs, macroGoals && macroGoals.carbs);
      $('totalFat').textContent = withGoal(totalFat, macroGoals && macroGoals.fat);
      const macroKcal = totalProtein * 4 + totalCarbs * 4 + totalFat * 9;
      const pctOf = (kcal) => macroKcal ? Math.round(kcal / macroKcal * 100) : 0;
      $('pctProtein').textContent = `${pctOf(totalProtein * 4)}%`;
      $('pctCarbs').textContent = `${pctOf(totalCarbs * 4)}%`;
      $('pctFat').textContent = `${pctOf(totalFat * 9)}%`;

      $('dateLabel').textContent = formatDateLabel(selectedDate);
      $('nextDayBtn').disabled = selectedDate >= todayISO();
      $('foodSectionTitle').textContent = selectedDate === todayISO() ? 'Mai étkezések' : `Étkezések – ${formatDateLabel(selectedDate)}`;
    };

    const renderWater = () => {
      const ml = getWater();
      $('waterStats').textContent = `${(ml / 1000).toFixed(2).replace(/\.?0+$/, '')} / ${(WATER_GOAL / 1000)} l`;
      $('waterFill').style.width = Math.min(100, ml / WATER_GOAL * 100) + '%';
      const glasses = $('waterGlasses');
      const total = WATER_GOAL / WATER_STEP;
      const filled = Math.floor(ml / WATER_STEP);
      glasses.innerHTML = Array.from({ length: Math.max(total, filled) }, (_, i) =>
        `<span class="glass ${i < filled ? 'on' : ''}">💧</span>`).join('');
    };

    const renderWeek = () => {
      const wrap = $('weekChart');
      const all = getAllFoods();
      const target = getTarget();
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const iso = toISO(d);
        const kcal = all.filter(f => f.date === iso).reduce((a, f) => a + Number(f.calories), 0);
        days.push({ iso, kcal, label: d.toLocaleDateString('hu-HU', { weekday: 'short' }) });
      }
      const max = Math.max(target * 1.15, ...days.map(d => d.kcal));
      wrap.innerHTML = days.map(d => `
        <button type="button" class="week-col ${d.iso === selectedDate ? 'sel' : ''}" data-date="${d.iso}" title="${d.kcal} kcal">
          <span class="week-val">${d.kcal || ''}</span>
          <span class="week-bar-wrap"><span class="week-bar ${d.kcal > target ? 'over' : ''}" style="height:${d.kcal / max * 100}%"></span></span>
          <span class="week-lbl">${d.label}</span>
        </button>`).join('');
      const vals = days.filter(d => d.kcal > 0);
      $('weekAvg').textContent = vals.length
        ? `7 napos átlag: ${Math.round(vals.reduce((a, d) => a + d.kcal, 0) / vals.length).toLocaleString()} kcal / nap`
        : 'Még nincs adat az elmúlt 7 napból.';
    };

    // ---------- Streak (egymást követő napok étkezésnaplóval) ----------
    const FS = window.FitShared;
    const getStreak = () => FS.calcStreak(new Set(getAllFoods().map(f => f.date).filter(Boolean)));

    const renderStreak = () => {
      const card = $('streakCard');
      if (!card) return;
      const st = getStreak();
      const logged = new Set(getAllFoods().map(f => f.date));

      $('streakCount').textContent = st.current;
      $('streakBest').textContent = st.best;
      card.classList.toggle('is-active', st.current > 0 && st.loggedToday);
      card.classList.toggle('at-risk', st.atRisk);
      card.classList.toggle('is-cold', st.current === 0);

      let msg;
      if (st.loggedToday) msg = st.current >= 2 ? `Szuper! ${st.current} napja egyfolytában naplózol – ma is megvan.` : 'Mai étkezés rögzítve – a streaked elindult!';
      else if (st.atRisk) msg = `Rögzíts ma legalább egy étkezést, hogy ne szakadjon meg a ${st.current} napos sorozatod!`;
      else msg = st.best > 0 ? `Rögzíts ma egy étkezést és indul az új streak – a rekordod ${st.best} nap, döntsd meg!` : 'Rögzíts ma egy étkezést, és elindul az első streaked!';
      $('streakMsg').textContent = msg;

      // Elmúlt 7 nap
      const today = todayISO();
      let html = '';
      for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const iso = toISO(d);
        const on = logged.has(iso);
        html += `<div class="streak-day ${on ? 'on' : ''} ${iso === today ? 'today' : ''}" style="--i:${6 - i}">
          <span class="streak-dot">${on ? '🔥' : ''}</span>
          <span class="streak-lbl">${d.toLocaleDateString('hu-HU', { weekday: 'short' })}</span></div>`;
      }
      $('streakWeek').innerHTML = html;

      // Következő mérföldkő + jelvények
      const next = FS.MILESTONES.find(m => m > st.current);
      const prevM = [...FS.MILESTONES].reverse().find(m => m <= st.current) || 0;
      const nextEl = $('streakNext');
      if (next) {
        const pct = Math.round((st.current - prevM) / (next - prevM) * 100);
        nextEl.innerHTML = `<div class="streak-next-top"><span>Következő mérföldkő: <b>${next} nap</b></span><span>${next - st.current} nap múlva</span></div>
          <div class="streak-bar"><span style="width:${pct}%"></span></div>`;
      } else {
        nextEl.innerHTML = '<div class="streak-next-top"><span>🏆 Minden mérföldkövet teljesítettél – legenda vagy!</span></div>';
      }
      $('streakBadges').innerHTML = FS.MILESTONES.map(m =>
        `<span class="streak-badge ${st.best >= m ? 'earned' : ''}" title="${m} napos streak">${st.best >= m ? '🏅' : '🔒'} ${m}</span>`).join('');
    };

    const celebrateIfNew = (before) => {
      if (selectedDate !== todayISO() || before.loggedToday) return;
      const after = getStreak();
      if (!after.loggedToday) return;
      const card = $('streakCard');
      if (card) {
        card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
        card.scrollIntoView({ behavior: FS.reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
      }
      if (FS.MILESTONES.includes(after.current)) {
        FS.confetti(90);
        FS.toast(`🏅 ${after.current} napos mérföldkő – gratulálunk!`);
      } else {
        FS.toast(after.current > 1 ? `🔥 ${after.current}. napos streak!` : '🔥 Elindult a streaked!');
      }
    };

    const renderAll = () => { renderFoods(); renderWater(); renderWeek(); renderStreak(); };

    // ---------- Étel hozzáadása / törlés ----------
    const addFoodEntry = (entry) => {
      const before = getStreak();
      const all = getAllFoods();
      all.push({ id: newId(), date: selectedDate, image: '', ...entry });
      saveAllFoods(all);
      renderAll();
      celebrateIfNew(before);
    };

    foodList.addEventListener('click', (e) => {
      const btn = e.target.closest('.delete-food-btn');
      if (!btn) return;
      saveAllFoods(getAllFoods().filter(f => f.id !== btn.dataset.id));
      renderAll();
    });

    if (editTargetBtn) {
      editTargetBtn.addEventListener('click', () => {
        const newTarget = prompt('Add meg az új napi kalóriakeretet (kcal):', getTarget());
        if (newTarget && !isNaN(newTarget) && Number(newTarget) > 0) {
          localStorage.setItem(targetStorageKey, newTarget);
          try {
            const pk = `profile_${email}`;
            const pr = JSON.parse(localStorage.getItem(pk));
            if (pr) { pr.calories = Number(newTarget); localStorage.setItem(pk, JSON.stringify(pr)); }
          } catch (err) { /* a profil nem kritikus */ }
          renderAll();
        }
      });
    }

    if (openFoodModalBtn && closeFoodModalBtn && foodModal) {
      openFoodModalBtn.addEventListener('click', () => foodModal.classList.add('open'));
      closeFoodModalBtn.addEventListener('click', () => foodModal.classList.remove('open'));
    }

    if (addFoodForm) {
      addFoodForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const entry = {
          category: $('food-category').value,
          name: $('food-name').value.trim(),
          calories: Number($('food-calories').value),
          image: $('food-image').value.trim(),
          protein: Number($('food-protein').value) || 0,
          carbs: Number($('food-carbs').value) || 0,
          fat: Number($('food-fat').value) || 0
        };
        const saveBox = $('food-save-recipe');
        if (saveBox && saveBox.checked) {
          const customs = getCustomRecipes();
          customs.push({ id: 'c_' + newId(), emoji: '⭐', time: '', ingredients: 'Saját recept', custom: true, ...entry });
          saveCustomRecipes(customs);
        }
        addFoodEntry(entry);
        addFoodForm.reset();
        foodModal.classList.remove('open');
      });
    }

    // ---------- Receptkönyv ----------
    const recipeModal = $('recipeModal');
    const recipeListEl = $('recipeList');

    const renderRecipes = () => {
      const q = recipeQuery.trim().toLowerCase();
      const list = getAllRecipes().filter(r => {
        const catOk = recipeFilter === 'Mind' || (recipeFilter === 'Saját' ? r.custom : r.category === recipeFilter);
        return catOk && (!q || r.name.toLowerCase().includes(q) || (r.ingredients || '').toLowerCase().includes(q));
      });

      document.querySelectorAll('#recipeChips .chip').forEach(c => c.classList.toggle('active', c.dataset.cat === recipeFilter));

      if (!list.length) {
        recipeListEl.innerHTML = `<p class="empty-msg">Nincs találat.</p>`;
        return;
      }

      recipeListEl.innerHTML = list.map(r => `
        <div class="recipe-item">
          <div class="recipe-top">
            <div class="food-img food-emoji">${esc(r.emoji || '🍽️')}</div>
            <div class="group-meta recipe-meta">
              <h3>${esc(r.name)}</h3>
              <p>${esc(r.category)} · ${r.calories} kcal · P ${r.protein}g · Ch ${r.carbs}g · Zs ${r.fat}g</p>
            </div>
          </div>
          <details class="recipe-details">
            <summary>Hozzávalók${r.time ? ' · ' + esc(r.time) : ''}</summary>
            <p>${esc(r.ingredients || '')}</p>
          </details>
          <div class="recipe-actions">
            <select class="portion" data-id="${esc(r.id)}" aria-label="Adag">
              <option value="0.5">½ adag</option>
              <option value="1" selected>1 adag</option>
              <option value="1.5">1½ adag</option>
              <option value="2">2 adag</option>
            </select>
            <button type="button" class="btn-primary btn-sm add-recipe-btn" data-id="${esc(r.id)}">Hozzáadás</button>
            ${r.custom ? `<button type="button" class="btn-join btn-danger del-recipe-btn" data-id="${esc(r.id)}">Törlés</button>` : ''}
          </div>
        </div>`).join('');
    };

    if (recipeModal) {
      $('openRecipeModalBtn').addEventListener('click', () => { renderRecipes(); recipeModal.classList.add('open'); });
      $('closeRecipeModalBtn').addEventListener('click', () => recipeModal.classList.remove('open'));
      recipeModal.addEventListener('click', (e) => { if (e.target === recipeModal) recipeModal.classList.remove('open'); });

      $('recipeSearch').addEventListener('input', (e) => { recipeQuery = e.target.value; renderRecipes(); });
      $('recipeChips').addEventListener('click', (e) => {
        const chip = e.target.closest('.chip');
        if (!chip) return;
        recipeFilter = chip.dataset.cat;
        renderRecipes();
      });

      recipeListEl.addEventListener('click', (e) => {
        const addBtn = e.target.closest('.add-recipe-btn');
        const delBtn = e.target.closest('.del-recipe-btn');

        if (addBtn) {
          const r = getAllRecipes().find(x => x.id === addBtn.dataset.id);
          if (!r) return;
          const sel = addBtn.parentElement.querySelector('.portion');
          const p = Number(sel.value) || 1;
          const portionLabel = { '0.5': '½', '1.5': '1½', '2': '2' }[sel.value];
          addFoodEntry({
            category: MEALS.includes(r.category) ? r.category : 'Ebéd',
            name: p === 1 ? r.name : `${r.name} (${portionLabel} adag)`,
            emoji: r.emoji,
            calories: Math.round(r.calories * p),
            protein: Math.round(r.protein * p),
            carbs: Math.round(r.carbs * p),
            fat: Math.round(r.fat * p)
          });
          addBtn.textContent = '✓ Hozzáadva';
          setTimeout(() => { addBtn.textContent = 'Hozzáadás'; }, 1200);
        }

        if (delBtn) {
          if (!confirm('Biztosan törlöd ezt a saját receptet?')) return;
          saveCustomRecipes(getCustomRecipes().filter(x => x.id !== delBtn.dataset.id));
          renderRecipes();
        }
      });
    }

    // ---------- Víz, napváltás, heti diagram ----------
    $('waterAddBtn').addEventListener('click', () => { setWater(getWater() + WATER_STEP); renderWater(); });
    $('waterSubBtn').addEventListener('click', () => { setWater(getWater() - WATER_STEP); renderWater(); });
    $('prevDayBtn').addEventListener('click', () => shiftDate(-1));
    $('nextDayBtn').addEventListener('click', () => shiftDate(1));
    $('todayBtn').addEventListener('click', () => { selectedDate = todayISO(); renderAll(); });
    $('weekChart').addEventListener('click', (e) => {
      const col = e.target.closest('.week-col');
      if (!col) return;
      selectedDate = col.dataset.date;
      renderAll();
    });

    // ---------- Előző napi étkezések másolása ----------
    $('copyYesterdayBtn').addEventListener('click', () => {
      const d = fromISO(selectedDate); d.setDate(d.getDate() - 1);
      const prev = getAllFoods().filter(f => f.date === toISO(d));
      if (!prev.length) { alert('Az előző napon nincs rögzített étel.'); return; }
      if (!confirm(`${prev.length} étel másolása az előző napról?`)) return;
      const before = getStreak();
      const all = getAllFoods();
      prev.forEach(f => all.push({ ...f, id: newId(), date: selectedDate }));
      saveAllFoods(all);
      renderAll();
      celebrateIfNew(before);
    });

    // ---------- Napi adatok exportálása ----------
    $('exportBtn').addEventListener('click', () => {
      const rows = [['Dátum', 'Étkezés', 'Étel', 'kcal', 'Fehérje (g)', 'Szénhidrát (g)', 'Zsír (g)']];
      getAllFoods().sort((a, b) => a.date.localeCompare(b.date)).forEach(f =>
        rows.push([f.date, f.category, `"${String(f.name).replace(/"/g, '""')}"`, f.calories, f.protein || 0, f.carbs || 0, f.fat || 0]));
      const blob = new Blob(['\ufeff' + rows.map(r => r.join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'kaloria-naplo.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    });

    renderAll();
  }

  // ==========================================
  // 4. CSOPORT MODÁL (INDEX.HTML)
  // ==========================================
  const openModalBtn = document.getElementById('openModalBtn');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const groupModal = document.getElementById('groupModal');

  if (openModalBtn && closeModalBtn && groupModal) {
    openModalBtn.addEventListener('click', () => groupModal.classList.add('open'));
    closeModalBtn.addEventListener('click', () => groupModal.classList.remove('open'));
  }

// ==========================================
  // 5. EDZÉSTERVEK ÉS RÉSZLETES NÉZET KEZELÉSE
  // ==========================================
  const defaultWorkoutPlans = {
    '1': {
      title: 'Push - Pull - Leg',
      subtitle: 'Toló - Húzó - Láb felosztás',
      image: 'https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?q=80&w=1200&auto=format&fit=crop',
      description: 'A Push-Pull-Legs az egyik leghatékonyabb edzésosztás. Lehetővé teszi az egyes izomcsoportok célzott és intenzív megdolgoztatását, miközben elegendő pihenőidőt biztosít a regenerációhoz.',
      schedule: [
        { day: 'Hétfő', name: 'Push (Mell, Váll, Tricepsz)', details: ['Fekvenyomás rúddal: 4x8-10', 'Incline kézi súlyzós nyomás: 3x10', 'Mellről nyomás: 3x10', 'Tricepsz letolás csigán: 4x12'] },
        { day: 'Kedd', name: 'Pull (Hát, Bicepsz, Hátsó váll)', details: ['Mellhez húzás / Húzódzkodás: 4x8', 'Döntött törzsű evezés: 4x10', 'Facepull (Arcrashúzás): 3x15', 'Bicepsz franciarúddal: 3x12'] },
        { day: 'Szerda', name: 'Legs (Láb, Has)', details: ['Guggolás rúddal: 4x8', 'Román felhúzás (RDL): 4x10', 'Lábtolás gépben: 3x12', 'Vádli állva + Hasprés: 4x15'] },
        { day: 'Csütörtök', name: 'Pihenőnap', details: ['Könnyű séta, mobilizáció és nyújtás'] },
        { day: 'Péntek', name: 'Push (Váll fókusz)', details: ['Kézi súlyzós nyomás: 4x10', 'Oldalemelés: 4x12-15', 'Tolódzkodás: 3x8-10'] },
        { day: 'Szombat', name: 'Pull (Hát fókusz)', details: ['T-rúdos evezés: 4x10', 'Egykezes evezés kézi súlyzóval: 3x12', 'Kalapács bicepsz: 3x12'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Teljes pihenés és regenerálódás'] }
      ]
    },
    '2': {
      title: 'Bro Split',
      subtitle: 'Klasszikus testépítő felosztás',
      image: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?q=80&w=1200&auto=format&fit=crop',
      description: 'Egyes napokon kifejezetten egy-egy izomcsoportra fókuszál. Ideális a maximális izom pumpáltság eléréséhez és a nagy volumenű terheléshez.',
      schedule: [
        { day: 'Hétfő', name: 'Mell nap', details: ['Fekvenyomás rúddal: 4x8', 'Ferde pados nyomás: 4x10', 'Tárogatás csigán: 3x12'] },
        { day: 'Kedd', name: 'Hát nap', details: ['Felhúzás: 4x6', 'Lehúzás széles fogással: 4x10', 'Evezés gépben: 3x12'] },
        { day: 'Szerda', name: 'Váll nap', details: ['Mellről nyomás: 4x8', 'Oldalemelés: 4x12', 'Döntött törzsű oldalemelés: 3x15'] },
        { day: 'Csütörtök', name: 'Kar nap', details: ['Bicepsz rúddal: 4x10', 'Koponyaürítő: 4x10', 'Tricepsz letolás: 3x12'] },
        { day: 'Péntek', name: 'Láb nap', details: ['Guggolás: 4x8', 'Lábhajítás gépben: 4x12', 'Lábnyújtás gépben: 3x12', 'Vádli: 4x15'] },
        { day: 'Szombat', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Pihenés'] }
      ]
    },
    '3': {
      title: 'Upper - Lower',
      subtitle: 'Alsó - Felsőtest felosztás',
      image: 'https://images.unsplash.com/photo-1574680096145-d05b474e2155?q=80&w=1200&auto=format&fit=crop',
      description: 'Heti 4 napos edzésterv, ami kiváló egyensúlyt teremt a terhelés és a pihenés között. Hetente kétszer ingerli a főbb izomcsoportokat.',
      schedule: [
        { day: 'Hétfő', name: 'Felsőtest A', details: ['Fekvenyomás: 4x8', 'Evezés rúddal: 4x8', 'Vállból nyomás: 3x10'] },
        { day: 'Kedd', name: 'Alsótest A', details: ['Guggolás: 4x8', 'Román felhúzás: 4x10', 'Vádli állva: 4x12'] },
        { day: 'Szerda', name: 'Pihenőnap', details: ['Séta, könnyű aktivitás'] },
        { day: 'Csütörtök', name: 'Felsőtest B', details: ['Ferde pados nyomás: 4x10', 'Húzódzkodás: 4x Max', 'Oldalemelés: 3x15'] },
        { day: 'Péntek', name: 'Alsótest B', details: ['Lábtolás: 4x12', 'Kitörések: 3x10/láb', 'Hasprés: 3x20'] },
        { day: 'Szombat', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Pihenés'] }
      ]
    },
    '4': {
      title: 'Alsó - Felsőtest csak rehab',
      subtitle: 'Teljes rehabilitációs edzésterv',
      image: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?q=80&w=1200&auto=format&fit=crop',
      description: 'Kímélő, mobilizációra és ízületi stabilitásra épülő edzésterv sérülések utáni visszatéréshez, regenerációhoz vagy gyógytornához.',
      schedule: [
        { day: 'Hétfő', name: 'Felső mobilitás', details: ['Rotátorköpeny gyakorlatok', 'Plank tartások', 'Gumiszalagos húzások'] },
        { day: 'Kedd', name: 'Alsó mobilitás', details: ['Glute bridge', 'Kagyló gyakorlat', 'Boka mobilizáció'] },
        { day: 'Szerda', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Csütörtök', name: 'Felső regeneráció', details: ['SMR hengerezés', 'Nyújtás', 'Könnyű gumiszalagos edzés'] },
        { day: 'Péntek', name: 'Alsó regeneráció', details: ['Saját testsúlyos fellépések', 'Egylábas egyensúlyozás'] },
        { day: 'Szombat', name: 'Séta & Nyújtás', details: ['30 perc könnyű séta'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Pihenés'] }
      ]
    },
    '5': {
      title: 'Full Body',
      subtitle: 'Teljes test edzés',
      image: 'https://images.unsplash.com/photo-1540497077202-7c8a3999166f?q=80&w=1200&auto=format&fit=crop',
      description: 'Minden edzésen az egész testet megmozgatja. Kezdőknek vagy időhiánnyal küzdőknek (heti 3 edzés) ideális választás.',
      schedule: [
        { day: 'Hétfő', name: 'Full Body A', details: ['Guggolás: 3x8', 'Fekvenyomás: 3x8', 'Döntött törzsű evezés: 3x8'] },
        { day: 'Kedd', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Szerda', name: 'Full Body B', details: ['Felhúzás: 3x5', 'Mellről nyomás: 3x8', 'Húzódzkodás: 3x8'] },
        { day: 'Csütörtök', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Péntek', name: 'Full Body C', details: ['Kitörések: 3x10', 'Ferde pados nyomás: 3x10', 'Kézi súlyzós evezés: 3x10'] },
        { day: 'Szombat', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Pihenés'] }
      ]
    },
    '6': {
      title: 'Mixed Workout',
      subtitle: 'Kevert funkcionális edzés',
      image: 'https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?q=80&w=1200&auto=format&fit=crop',
      description: 'Összetett gyakorlatok és funkcionális elemek ötvözete a jó állóképesség, erő és robbanékonyság fejlesztéséhez.',
      schedule: [
        { day: 'Hétfő', name: 'Push/Pull kevert', details: ['Fekvenyomás + Evezés: 4x10', 'Kardió intervallum: 15 perc'] },
        { day: 'Kedd', name: 'Láb & Has', details: ['Lábtolás: 4x12', 'Kettlebell swing: 4x15', 'Core edzés: 3 kör'] },
        { day: 'Szerda', name: 'Pihenőnap', details: ['Könnyű aktivitás'] },
        { day: 'Csütörtök', name: 'Kar & Váll kevert', details: ['Vállból nyomás + Bicepsz: 4x10', 'Oldalemelés: 4x12'] },
        { day: 'Péntek', name: 'Funkcionális nap', details: ['Súlyszán tolás', 'Kötélugrás', 'Kettlebell nyomás'] },
        { day: 'Szombat', name: 'Kardió / Séta', details: ['45 perc zóna 2 kardió'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Pihenés'] }
      ]
    },
    '7': {
      title: 'Rehab - Edzés',
      subtitle: 'Hibrid rehabilitáció és erőnlét',
      image: 'https://images.unsplash.com/photo-1518611012118-696072aa579a?q=80&w=1200&auto=format&fit=crop',
      description: 'Normál erősítő edzések kiegészítve prevenciós és rehabilitációs elemekkel az ízületek és szalagok védelme érdekében.',
      schedule: [
        { day: 'Hétfő', name: 'Váll rehab + Felső', details: ['Rotátorköpeny bemelegítés', 'Kézi súlyzós nyomás: 3x10', 'Facepull: 4x15'] },
        { day: 'Kedd', name: 'Térd rehab + Alsó', details: ['Csípő aktiváció', 'Könnyű guggolás: 3x10', 'Combtő erősítés: 3x12'] },
        { day: 'Szerda', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Csütörtök', name: 'Hát & Törzs', details: ['Plank variációk', 'Madár-kutya gyakorlat', 'Húzódzkodás gumipánttal'] },
        { day: 'Péntek', name: 'Kardió & Nyújtás', details: ['Evezőpad / Kerékpár: 20 perc', 'Teljes test nyújtás'] },
        { day: 'Szombat', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Pihenés'] }
      ]
    }
  };

  // Továbbfejlesztett és rugalmas szövegfeldolgozó
  const getPresetSchedule = (type, customText) => {
    if (type === 'fullbody') {
      return [
        { day: 'Hétfő', name: 'Full Body A (Mell, Láb, Hát)', details: ['Guggolás rúddal: 4x8', 'Fekvenyomás: 4x8', 'Döntött törzsű evezés: 4x10', 'Vállból nyomás: 3x10'] },
        { day: 'Kedd', name: 'Pihenőnap', details: ['Regeneráció, könnyű séta'] },
        { day: 'Szerda', name: 'Full Body B (Erőfókusz)', details: ['Felhúzás: 4x6', 'Ferde pados nyomás: 4x8', 'Lehúzás csigán: 4x10', 'Bicepsz & Tricepsz: 3x12'] },
        { day: 'Csütörtök', name: 'Pihenőnap', details: ['Pihenés'] },
        { day: 'Péntek', name: 'Full Body C (Volumen)', details: ['Lábtolás: 4x12', 'Tolódzkodás: 3x10', 'T-rúdos evezés: 4x10', 'Oldalemelés: 4x12'] },
        { day: 'Szombat', name: 'Pihenőnap / Aktiválás', details: ['Könnyű kardió, nyújtás'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Teljes pihenőnap'] }
      ];
    } else if (type === 'ppl') {
      return [
        { day: 'Hétfő', name: 'Push (Mell, Váll, Tricepsz)', details: ['Fekvenyomás: 4x8', 'Mellről nyomás: 3x10', 'Kézi súlyzós tárogatás: 3x12', 'Tricepsz letolás: 4x12'] },
        { day: 'Kedd', name: 'Pull (Hát, Bicepsz, Hátsó váll)', details: ['Húzódzkodás / Mellhez húzás: 4x8', 'Evezés kézi súlyzóval: 4x10', 'Facepull: 3x15', 'Bicepsz franciarúddal: 3x12'] },
        { day: 'Szerda', name: 'Legs (Láb, Vádli, Has)', details: ['Guggolás: 4x8', 'Román felhúzás: 4x10', 'Lábnyújtás & Hajítás: 3x12', 'Vádli állva: 4x15'] },
        { day: 'Csütörtök', name: 'Pihenőnap', details: ['Regenerálódás'] },
        { day: 'Péntek', name: 'Push / Pull Kevert', details: ['Ferde pados nyomás: 4x10', 'Döntött törzsű evezés: 4x10', 'Oldalemelés: 4x15'] },
        { day: 'Szombat', name: 'Láb & Has', details: ['Lábtolás: 4x12', 'Kitörések: 3x10/láb', 'Hasprés csigán: 4x15'] },
        { day: 'Vasárnap', name: 'Pihenőnap', details: ['Pihenés'] }
      ];
    } else {
      const days = ['Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat', 'Vasárnap'];
      
      // Feldolgozzuk a beírt szöveget: szétbontjuk vesszők vagy új sorok szerint
      let rawItems = customText
        ? customText.split(/[\n,]+/).map(item => item.trim()).filter(item => item.length > 0)
        : [];

      // Ha nincs megadva semmi, akkor alapértelmezett üzenet
      if (rawItems.length === 0) {
        rawItems = ['Guggolás 4x8', 'Fekvenyomás 4x8', 'Evezés 4x10'];
      }

      // Ellenőrizzük, hogy vannak-e megadva specifikus napnevek (pl. Hétfő: Guggolás)
      const hasDayNames = rawItems.some(item => days.some(d => item.toLowerCase().startsWith(d.toLowerCase())));

      if (hasDayNames) {
        return days.map((dayName, idx) => {
          const matchedItems = rawItems.filter(item => item.toLowerCase().startsWith(dayName.toLowerCase()));
          let details = matchedItems.map(item => item.replace(new RegExp(`^${dayName}:?`, 'i'), '').trim()).filter(i => i !== '');

          if (details.length === 0) {
            return {
              day: dayName,
              name: idx % 2 === 1 ? 'Pihenőnap' : 'Aktív pihenés',
              details: [idx % 2 === 1 ? 'Pihenés és regeneráció' : 'Séta, könnyű kardió']
            };
          }

          return {
            day: dayName,
            name: `${dayName} Edzés`,
            details: details
          };
        });
      } else {
        // Ha csak egy sima lista lett beírva (pl. "Guggolás 4x8, Fekvenyomás 4x8, Evezés 3x10")
        // Akkor az edzésnapokra szétdobjuk a megadott gyakorlatokat
        return days.map((dayName, idx) => {
          if (idx === 0 || idx === 2 || idx === 4) { // Hétfő, Szerda, Péntek edzésnap
            return {
              day: dayName,
              name: `${dayName} Edzés`,
              details: rawItems
            };
          }
          return {
            day: dayName,
            name: 'Pihenőnap',
            details: ['Pihenés és regeneráció']
          };
        });
      }
    }
  };

  const getCustomPlans = () => JSON.parse(localStorage.getItem('customWorkoutPlans')) || {};
  // A csoportok magukkal hozzák az egyéni tervüket, így a tagok is látják és el tudják indítani
  const getGroupPlans = () => {
    const out = {};
    Object.values(window.FitShared.allGroups()).forEach(g => { if (g && g.planSnapshot && g.planId) out[g.planId] = g.planSnapshot; });
    return out;
  };
  const getAllWorkoutPlans = () => ({ ...defaultWorkoutPlans, ...getGroupPlans(), ...getCustomPlans() });
  window.FitShared.getAllPlans = getAllWorkoutPlans;

  // DOM Elemek kiválasztása
  const openNewPlanModalBtn = document.getElementById('openNewPlanModalBtn');
  const closeNewPlanModalBtn = document.getElementById('closeNewPlanModalBtn');
  const newPlanModal = document.getElementById('newPlanModal');
  const createPlanForm = document.getElementById('createPlanForm');
  const workoutCardsContainer = document.getElementById('workoutCardsContainer');
  const planSplitSelect = document.getElementById('plan-split');
  const customExercisesGroup = document.getElementById('custom-exercises-group');

  if (planSplitSelect && customExercisesGroup) {
    planSplitSelect.addEventListener('change', (e) => {
      if (e.target.value === 'custom') {
        customExercisesGroup.style.display = 'block';
      } else {
        customExercisesGroup.style.display = 'none';
      }
    });
  }

  if (openNewPlanModalBtn && closeNewPlanModalBtn && newPlanModal) {
    openNewPlanModalBtn.addEventListener('click', () => newPlanModal.classList.add('open'));
    closeNewPlanModalBtn.addEventListener('click', () => newPlanModal.classList.remove('open'));
  }

  const renderCustomWorkoutCards = () => {
    if (!workoutCardsContainer) return;

    const customPlans = getCustomPlans();
    Object.keys(customPlans).forEach(id => {
      if (document.getElementById(`custom-plan-card-${id}`)) return;

      const plan = customPlans[id];
      const cardEl = document.createElement('div');
      cardEl.className = 'workout-card';
      cardEl.id = `custom-plan-card-${id}`;

      const defaultImg = 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?q=80&w=800&auto=format&fit=crop';
      const imgSrc = plan.image && plan.image.trim() !== '' ? plan.image : defaultImg;

      cardEl.innerHTML = `
        <div class="card-image-wrapper">
          <img src="${FitShared.esc(imgSrc)}" class="card-image" alt="${FitShared.esc(plan.title)}" onerror="this.src='${defaultImg}'">
        </div>
        <div class="card-content">
          <h3 class="card-title">${FitShared.esc(plan.title)}</h3>
          <p class="card-subtitle">${FitShared.esc(plan.subtitle)}</p>
          <a href="workout-detail.html?id=${encodeURIComponent(id)}" class="btn-primary card-btn">
            Edzésterv indítása <i data-lucide="chevron-right"></i>
          </a>
        </div>
      `;
      workoutCardsContainer.appendChild(cardEl);
    });

    if (window.lucide) {
      lucide.createIcons();
    }
  };

  if (createPlanForm) {
    createPlanForm.addEventListener('submit', (e) => {
      e.preventDefault();

      const title = document.getElementById('plan-title').value.trim();
      const subtitle = document.getElementById('plan-subtitle').value.trim();
      const description = document.getElementById('plan-desc').value.trim();
      const splitType = document.getElementById('plan-split').value;
      const customExercises = document.getElementById('plan-custom-exercises')?.value || '';
      const image = document.getElementById('plan-image').value.trim();

      const planId = 'custom_' + Date.now();

      const newPlan = {
        title,
        subtitle,
        description,
        image: image || 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?q=80&w=800&auto=format&fit=crop',
        schedule: getPresetSchedule(splitType, customExercises)
      };

      const customPlans = getCustomPlans();
      customPlans[planId] = newPlan;
      localStorage.setItem('customWorkoutPlans', JSON.stringify(customPlans));

      createPlanForm.reset();
      if (customExercisesGroup) customExercisesGroup.style.display = 'none';
      newPlanModal.classList.remove('open');

      renderCustomWorkoutCards();
    });
  }

  renderCustomWorkoutCards();

  // RÉSZLETES NÉZET KEZELÉSE (WORKOUT-DETAIL.HTML)
  const FSd = window.FitShared;
  const todayWeekdayIdx = () => (new Date().getDay() + 6) % 7; // hétfő = 0

  // "Egyéni edzés indítása" (workout.html): az edzéslejátszó terv- és napválasztóval nyílik meg
  const playerMissing = () => alert('Az edzéslejátszó nem töltődött be. Ellenőrizd, hogy a workout-player.js és a features.css ugyanabban a mappában van, mint a script.js, és a HTML-ben be vannak húzva.');
  const quickStartBtn = document.getElementById('quickStartBtn');
  if (quickStartBtn) {
    quickStartBtn.addEventListener('click', () => {
      if (!window.WorkoutPlayer) { playerMissing(); return; }
      const plans = getAllWorkoutPlans();
      const last = localStorage.getItem('lastWorkoutPlan');
      // Ha csoportban vagy, alapból a csoport közös terve nyílik meg
      const grp = FSd.currentUser() ? FSd.groupForUser(FSd.currentUser().email) : null;
      const planId = plans[last] ? last : (grp && plans[grp.planId] ? grp.planId : '1');
      window.WorkoutPlayer.open({ plans, planId, plan: plans[planId], dayIndex: todayWeekdayIdx() });
    });
  }

  // Edzések fül: a csoport közös terve kiemelve, élő csatlakozási lehetőséggel
  const groupPlanSection = document.getElementById('groupPlanSection');
  if (groupPlanSection && currentUser) {
    const esc = FSd.esc;
    const renderGroupPlan = () => {
      const g = FSd.groupForUser(currentUser.email);
      const plan = g ? (getAllWorkoutPlans()[g.planId] || g.planSnapshot) : null;
      if (!g || !plan) { groupPlanSection.hidden = true; groupPlanSection.innerHTML = ''; return; }
      const sched = plan.schedule || [];
      const todayIdx = todayWeekdayIdx();
      const entry = sched[todayIdx];
      const rest = FSd.isRestDay(entry);
      const ws = FSd.weekStart();
      const doneDays = new Set(FSd.workoutHistory(currentUser.email).filter(w => String(w.planId) === String(g.planId))
        .map(w => FSd.workoutDay(w)).filter(d => d && d >= ws).map(d => (FSd.fromISO(d).getDay() + 6) % 7));
      const short = ['H', 'K', 'Sz', 'Cs', 'P', 'Szo', 'V'];
      const dots = sched.map((e, i) => `<span class="gp-day ${FSd.isRestDay(e) ? 'rest' : ''} ${doneDays.has(i) ? 'done' : ''} ${i === todayIdx ? 'today' : ''}" title="${esc(e.name)}">${short[i] || ''}</span>`).join('');
      const now = Date.now();
      const live = Object.entries(g.live || {}).filter(([em, l]) => em !== currentUser.email && l && !l.ended && now - Date.parse(l.updatedAt) < 90 * 60000);
      const liveHTML = live.map(([em, l]) => `
        <a class="gp-live" href="workout-detail.html?id=${encodeURIComponent(l.planId != null ? l.planId : g.planId)}&start=${l.dayIndex != null ? Number(l.dayIndex) : todayIdx}&join=${encodeURIComponent(em)}">
          <span class="live-dot"></span><span><b>${esc(l.name || em)}</b> most edz${l.progress != null ? ` · ${Number(l.progress)}%` : ''}</span><em>Csatlakozom</em>
        </a>`).join('');
      groupPlanSection.hidden = false;
      groupPlanSection.innerHTML = `
        <div class="section-header">A csoportod terve</div>
        <div class="group-plan-card">
          <div class="gp-head">
            <div><span class="gp-badge">${esc(g.name)}</span><h3>${esc(plan.title)}</h3><p>${esc(plan.subtitle || '')}</p></div>
          </div>
          <div class="gp-week" aria-label="Heti beosztás">${dots}</div>
          <p class="gp-today">${rest ? 'Ma pihenőnap a tervben 😴' : `Ma: <b>${esc(entry ? entry.name : '')}</b>`}</p>
          ${liveHTML ? `<div class="gp-lives">${liveHTML}</div>` : ''}
          <div class="gp-actions">
            <button type="button" class="btn-primary" id="gpStart" ${rest ? 'disabled' : ''}><i data-lucide="play"></i> Mai edzés indítása</button>
            <a class="btn-secondary" href="workout-detail.html?id=${encodeURIComponent(g.planId)}" style="text-decoration:none"><i data-lucide="calendar"></i> Teljes terv</a>
          </div>
        </div>`;
      if (window.lucide) window.lucide.createIcons();
      const start = document.getElementById('gpStart');
      if (start) start.addEventListener('click', () => {
        if (!window.WorkoutPlayer) { playerMissing(); return; }
        const plans = getAllWorkoutPlans();
        localStorage.setItem('lastWorkoutPlan', g.planId);
        window.WorkoutPlayer.open({ plans, planId: g.planId, plan: plans[g.planId] || g.planSnapshot, dayIndex: todayIdx });
      });
    };
    renderGroupPlan();
    window.addEventListener('fp:groups-updated', renderGroupPlan);
    window.addEventListener('fp:workout-saved', renderGroupPlan);
    window.addEventListener('storage', (e) => { if (e.key === 'fp_groups' || (e.key && e.key.startsWith('userGroup_'))) renderGroupPlan(); });
    if (window.FitSync) window.FitSync.startPolling(true);
  }

  const detailContainer = document.getElementById('workoutDetailContent');
  if (detailContainer) {
    const urlParams = new URLSearchParams(window.location.search);
    const requestedId = urlParams.get('id') || '1';
    const allPlans = getAllWorkoutPlans();
    const planId = allPlans[requestedId] ? requestedId : '1';
    const plan = allPlans[planId];
    const todayIdx = todayWeekdayIdx();
    const schedule = plan.schedule || [];
    const esc = FSd.esc;
    const safeImg = (u) => esc(u || 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?q=80&w=1200&auto=format&fit=crop');

    const todayEntry = schedule[todayIdx];
    const todayIsWorkout = todayEntry && !FSd.isRestDay(todayEntry);

    const tilesHTML = schedule.map((item, i) => {
      const rest = FSd.isRestDay(item);
      const today = i === todayIdx;
      return `
        <article class="day-tile ${rest ? 'is-rest' : ''} ${today ? 'is-today' : ''}" data-day="${i}" style="--i:${i}">
          <div class="day-tile-top">
            <span class="day-tile-name">${esc(item.day)}</span>
            <span class="day-tile-tags">
              ${today ? '<span class="pill pill-today">Ma</span>' : ''}
              <span class="pill ${rest ? 'pill-rest' : 'pill-work'}">${rest ? 'Pihenő' : 'Edzés'}</span>
            </span>
          </div>
          <div class="day-tile-title">${esc(item.name)}</div>
          <ul class="day-tile-list">
            ${(item.details || []).map(d => `<li><span>•</span><span>${esc(d)}</span></li>`).join('')}
          </ul>
          <div class="day-tile-done"><i data-lucide="check-circle-2"></i> Teljesítve</div>
          ${rest ? '' : `<button type="button" class="day-start" data-day="${i}"><i data-lucide="play"></i> Indítás</button>`}
        </article>`;
    }).join('');

    detailContainer.innerHTML = `
      <img src="${safeImg(plan.image)}" class="workout-banner" alt="${esc(plan.title)}">
      <div class="hero-box plan-hero">
        <h2>${esc(plan.title)}</h2>
        <p class="plan-sub">${esc(plan.subtitle)}</p>
        <p>${esc(plan.description)}</p>
        <button type="button" class="btn-primary start-plan-btn" id="startPlanBtn">
          <i data-lucide="play-circle"></i>
          ${todayIsWorkout ? `Mai edzés indítása · ${esc(todayEntry.name)}` : 'Edzés indítása – válassz napot'}
        </button>
      </div>
      <section class="plan-week">
        <div class="section-header" style="font-size: 1.3rem; font-weight: 700; margin-bottom: 16px;">Heti Beosztás</div>
        <div class="day-grid">${tilesHTML}</div>
      </section>`;

    const joinEmail = urlParams.get('join') || null;     // más edzéséhez csatlakozás
    const launch = (dayIndex) => {
      if (!window.WorkoutPlayer) { playerMissing(); return; }
      localStorage.setItem('lastWorkoutPlan', planId);
      window.WorkoutPlayer.open({ plan, planId, dayIndex, joinEmail });
    };

    detailContainer.addEventListener('click', (e) => {
      const tileBtn = e.target.closest('.day-start');
      if (tileBtn) { launch(Number(tileBtn.dataset.day)); return; }
      if (e.target.closest('#startPlanBtn')) launch(todayIdx);
    });

    // Az e heti, ennél a tervnél már teljesített napok megjelölése
    const markDone = () => {
      const email = currentUser && currentUser.email;
      if (!email) return;
      const ws = FSd.weekStart();
      const doneDays = new Set(FSd.workoutHistory(email)
        .filter(w => w.planId === planId)
        .map(w => FSd.workoutDay(w))
        .filter(d => d && d >= ws)
        .map(d => (FSd.fromISO(d).getDay() + 6) % 7));
      detailContainer.querySelectorAll('.day-tile').forEach(t => t.classList.toggle('is-done', doneDays.has(Number(t.dataset.day))));
    };
    markDone();
    window.addEventListener('fp:workout-saved', markDone);

    if (window.lucide) lucide.createIcons();

    // Csoportból érkezve (?start=today) a lejátszó automatikusan megnyílik
    if (urlParams.get('start')) {
      const qd = urlParams.get('start') === 'today' ? todayIdx : Number(urlParams.get('start'));
      // Az URL-ből kivesszük az indító paramétert, így újratöltéskor nem indul újra (és nem írja felül a folytatást)
      try { const u = new URL(location.href); u.searchParams.delete('start'); u.searchParams.delete('group'); u.searchParams.delete('join'); history.replaceState(null, '', u.pathname + u.search); } catch (e) { /* nem kritikus */ }
      setTimeout(() => {
        if (window.WorkoutPlayer && window.WorkoutPlayer.hasActive()) return;   // megkezdett edzés: a „Folytatás” sáv kezeli
        launch(Number.isInteger(qd) && qd >= 0 && qd < 7 ? qd : todayIdx);
      }, 450);
    }
  }

  // ==========================================
  // 6. CSOPORTOK (INDEX.HTML): létrehozás, csatlakozás, eredménytábla, aktivitás, üzenőfal
  // ==========================================
  const noGroupView = document.getElementById('noGroupView');
  const activeGroupView = document.getElementById('activeGroupView');

  if (noGroupView && activeGroupView && currentUser) {
    const FS = window.FitShared;
    const { esc, toISO, fromISO, todayISO, addDays, weekStart } = FS;
    const me = currentUser.email;

    const initialsOf = (name) => {
      const p = String(name).trim().split(' ');
      return ((p.length >= 2 ? p[0][0] + p[p.length - 1][0] : (p[0][0] || '')) || '?').toUpperCase();
    };

    const $g = (id) => document.getElementById(id);
    const myGroupName = $g('myGroupName');
    const myGroupDesc = $g('myGroupDesc');
    const myGroupPlan = $g('myGroupPlan');
    const myGroupCode = $g('myGroupCode');
    const groupTodayTitle = $g('groupTodayTitle');
    const groupTodayText = $g('groupTodayText');
    const groupStartBtn = $g('groupStartBtn');
    const groupChatMessages = $g('groupChatMessages');
    const groupChatForm = $g('groupChatForm');
    const groupChatInput = $g('groupChatInput');
    const createGroupForm = $g('createGroupForm');
    const leaveGroupBtn = $g('leaveGroupBtn');

    let period = 'week';    // 'week' | 'month'
    let metric = 'score';   // 'score' | 'workouts' | 'streak'
    let openMember = null;  // kinyitott tag (email)
    let curGroup = null;    // a most kirajzolt csoport (az összesítők innen jönnek)
    const iAmAdmin = (g) => ((g.members.find(m => m.email === me) || {}).role === 'admin');

    // ---------- Adatréteg: napi adatok tagonként ----------
    // Valódi tagok: a saját localStorage-adataikból (workoutHistory_, calories_).
    // Demó tagok (nyilvános csoportok): determinisztikus, a dátumból számolt példaadatok – a felületen jelölve.
    const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
    const rnd = (seed) => (hash(seed) % 10000) / 10000;

    const demoDay = (m, iso, plan) => {
      const wd = (fromISO(iso).getDay() + 6) % 7;
      const entry = plan && plan.schedule ? plan.schedule[wd] : null;
      const activity = 0.5 + (hash(m.email) % 35) / 100;
      const workouts = [];
      if (entry && !FS.isRestDay(entry) && rnd(m.email + iso + 'w') < activity) {
        const hour = 6 + Math.floor(rnd(m.email + iso + 'h') * 14);
        const minute = Math.floor(rnd(m.email + iso + 'm') * 60);
        const now = new Date();
        if (iso < todayISO() || hour <= now.getHours()) {
          workouts.push({
            name: `${plan.title} – ${entry.name}`,
            sets: 12 + Math.floor(rnd(m.email + iso + 's') * 12),
            minutes: 40 + Math.floor(rnd(m.email + iso + 'd') * 35),
            ts: `${iso}T${FS.pad(hour)}:${FS.pad(minute)}:00`
          });
        }
      }
      return { workouts, food: rnd(m.email + iso + 'f') < 0.85 };
    };

    const realDays = (m) => {
      const map = {};
      const slot = (d) => (map[d] = map[d] || { workouts: [], food: false });
      const sum = m.email !== me && curGroup && curGroup.summaries ? curGroup.summaries[m.email] : null;
      if (sum) {
        (sum.workouts || []).forEach(w => slot(w.date).workouts.push({ name: w.name || 'Edzés', sets: Number(w.sets) || 0, minutes: Number(w.minutes) || 0, ts: w.ts || w.date }));
        (sum.foodDays || []).forEach(d => { slot(d).food = true; });
        return map;
      }
      FS.workoutHistory(m.email).forEach(w => {
        const d = FS.workoutDay(w);
        if (!d) return;
        slot(d).workouts.push({
          name: w.name || 'Edzés',
          sets: Number(w.sets) || 0,
          minutes: Math.round((Number(w.durationSec) || 0) / 60),
          ts: w.date || d
        });
      });
      FS.foodDays(m.email).forEach(d => { slot(d).food = true; });
      return map;
    };

    const daySource = (m, plan) => {
      if (m.demo) {
        const cache = {};
        return (iso) => cache[iso] || (cache[iso] = demoDay(m, iso, plan));
      }
      const map = realDays(m);
      return (iso) => map[iso] || { workouts: [], food: false };
    };

    const isPrivate = (m) => {
      if (m.demo || m.email === me) return false;
      const sum = curGroup && curGroup.summaries ? curGroup.summaries[m.email] : null;
      return sum ? sum.public === false : !FS.publicProfile(m.email);
    };

    const memberStats = (m, plan, from, to) => {
      const get = daySource(m, plan);
      const today = todayISO();
      let workouts = 0, sets = 0, minutes = 0, logged = 0;
      for (let iso = from; iso <= to; iso = addDays(iso, 1)) {
        const d = get(iso);
        workouts += d.workouts.length;
        d.workouts.forEach(w => { sets += w.sets; minutes += w.minutes; });
        if (d.food) logged++;
      }
      const ws = weekStart();
      const weekDots = [];
      for (let i = 0; i < 7; i++) {
        const iso = addDays(ws, i);
        weekDots.push({ on: iso <= today && get(iso).workouts.length > 0, future: iso > today });
      }
      // Étkezési streak
      let foodSet;
      if (m.demo) { foodSet = new Set(); for (let i = 0; i < 120; i++) { const iso = addDays(today, -i); if (get(iso).food) foodSet.add(iso); } }
      else foodSet = FS.foodDays(m.email);
      const streak = FS.calcStreak(foodSet);
      // Utolsó edzés (max. 60 nap)
      let last = null;
      for (let i = 0; i < 60 && !last; i++) {
        const iso = addDays(today, -i);
        const w = get(iso).workouts;
        if (w.length) last = { iso, name: w[w.length - 1].name };
      }
      const score = workouts * 50 + sets * 2 + logged * 10;
      const trainedToday = get(today).workouts.length > 0;
      return { workouts, sets, minutes, logged, streak, weekDots, last, score, trainedToday };
    };

    const rangeFor = (p) => {
      const today = todayISO();
      return p === 'month' ? [addDays(today, -29), today] : [weekStart(), today];
    };

    const relDay = (iso) => {
      const diff = Math.round((fromISO(todayISO()) - fromISO(iso)) / 86400000);
      return diff <= 0 ? 'ma' : diff === 1 ? 'tegnap' : `${diff} napja`;
    };

    // ---------- Eredménytábla ----------
    const MEDALS = ['🥇', '🥈', '🥉'];
    const metricValue = (st) => metric === 'workouts' ? { v: st.workouts, u: 'edzés' }
      : metric === 'streak' ? { v: st.streak.current, u: 'nap' }
      : { v: st.score, u: 'pont' };

    const renderLeaderboard = (group, plan) => {
      const [from, to] = rangeFor(period);
      const rows = group.members.map(m => ({ m, priv: isPrivate(m), st: isPrivate(m) ? null : memberStats(m, plan, from, to) }));
      const visible = rows.filter(r => !r.priv).sort((a, b) => {
        const av = metricValue(a.st).v, bv = metricValue(b.st).v;
        return bv - av || b.st.score - a.st.score || a.m.name.localeCompare(b.m.name, 'hu');
      });
      const hidden = rows.filter(r => r.priv);
      const max = Math.max(1, ...visible.map(r => metricValue(r.st).v));

      const cheers = group.cheers || [];
      const wsStart = weekStart();
      const today = todayISO();

      const html = visible.map((r, i) => {
        const { m, st } = r;
        const val = metricValue(st);
        const isMe = m.email === me;
        const open = openMember === m.email;
        const received = cheers.filter(c => c.to === m.email && c.day >= wsStart).length;
        const cheeredToday = cheers.some(c => c.from === me && c.to === m.email && c.day === today);
        const streakTxt = st.streak.current > 0 ? `🔥 ${st.streak.current} nap` : '–';
        const dots = st.weekDots.map(d => `<i class="${d.on ? 'on' : ''} ${d.future ? 'future' : ''}"></i>`).join('');
        return `
          <div class="lb-item ${open ? 'open' : ''} ${isMe ? 'is-me' : ''}" data-key="${esc(m.email)}" style="--i:${i}">
            <button type="button" class="lb-row" aria-expanded="${open}">
              <span class="lb-rank">${MEDALS[i] && val.v > 0 ? MEDALS[i] : i + 1}</span>
              <span class="member-avatar">${esc(initialsOf(m.name))}</span>
              <span class="lb-info">
                <strong>${esc(m.name)}${isMe ? ' <em>(Ti)</em>' : ''}${m.demo ? ' <span class="demo-tag">demó</span>' : ''}${m.role === 'admin' ? ' <span class="admin-tag">alapító</span>' : ''}${st.trainedToday ? ' <span class="today-tag">✔ ma edzett</span>' : ''}</strong>
                <small>${st.workouts} edzés · ${streakTxt}</small>
              </span>
              <span class="lb-dots" title="Ezen a héten">${dots}</span>
              <span class="lb-val"><b>${val.v}</b><i>${val.u}</i></span>
              <i data-lucide="chevron-down" class="lb-chev"></i>
            </button>
            <div class="lb-bar"><span style="--w:${Math.round(val.v / max * 100)}%"></span></div>
            <div class="lb-detail"><div class="lb-detail-in">
              <div class="lb-stats">
                <div><span>Edzés</span><b>${st.workouts}</b></div>
                <div><span>Edzésidő</span><b>${st.minutes >= 60 ? Math.floor(st.minutes / 60) + ' ó ' + (st.minutes % 60) + ' p' : st.minutes + ' p'}</b></div>
                <div><span>Sorozat</span><b>${st.sets}</b></div>
                <div><span>Kaja-streak</span><b>🔥 ${st.streak.current}<small> / rekord ${st.streak.best}</small></b></div>
                <div><span>Naplózott nap</span><b>${st.logged}</b></div>
                <div><span>Pont</span><b>${st.score}</b></div>
              </div>
              <div class="lb-last">${st.last ? `Utolsó edzés: <b>${esc(st.last.name)}</b> · ${relDay(st.last.iso)}` : 'Még nincs rögzített edzés.'}</div>
              ${isMe ? (received ? `<div class="lb-cheers">💪 ${received} szurkolást kaptál ezen a héten</div>` : '')
                : `<button type="button" class="cheer-btn ${cheeredToday ? 'done' : ''}" data-to="${esc(m.email)}" ${cheeredToday ? 'disabled' : ''}>💪 ${cheeredToday ? 'Ma már szurkoltál' : 'Szurkolok!'}${received ? ` <span>${received}</span>` : ''}</button>`}
              ${!isMe && !m.demo && iAmAdmin(group) ? `<button type="button" class="kick-btn" data-email="${esc(m.email)}" data-name="${esc(m.name)}"><i data-lucide="user-minus"></i> Eltávolítás</button>` : ''}
            </div></div>
          </div>`;
      }).join('');

      const hiddenHtml = hidden.length ? `<div class="lb-hidden">🔒 ${hidden.map(r => esc(r.m.name)).join(', ')} – privát profil</div>` : '';
      $g('leaderboard').innerHTML = html + hiddenHtml;
      if (window.lucide) lucide.createIcons();
    };

    // ---------- Heti csapatcél ----------
    const renderTeamGoal = (group, plan) => {
      const [from, to] = rangeFor('week');
      const active = group.members.filter(m => !isPrivate(m));
      const total = active.reduce((a, m) => a + memberStats(m, plan, from, to).workouts, 0);
      const goal = Number(group.weeklyGoal) || Math.max(4, group.members.length * 2);
      const pct = Math.min(100, Math.round(total / goal * 100));
      const reached = total >= goal;
      const canEdit = group.public || (group.members.find(m => m.email === me) || {}).role === 'admin';
      $g('teamGoal').innerHTML = `
        <div class="goal-top">
          <span>🎯 Csapat heti cél</span>
          <span><b>${total}</b> / ${goal} edzés ${canEdit ? '<button type="button" class="goal-edit" title="Cél módosítása"><i data-lucide="pencil"></i></button>' : ''}</span>
        </div>
        <div class="goal-bar ${reached ? 'reached' : ''}"><span style="--w:${pct}%"></span></div>
        <div class="goal-note">${reached ? '🎉 A csapat teljesítette a heti célt – szép munka!' : `Még ${goal - total} edzés kell a heti célig.`}</div>`;
      if (window.lucide) lucide.createIcons();
    };

    // ---------- Aktivitás-feed ----------
    const renderFeed = (group, plan) => {
      const events = [];
      const today = todayISO();
      group.members.filter(m => !isPrivate(m)).forEach(m => {
        const get = daySource(m, plan);
        for (let i = 0; i < 14; i++) {
          const iso = addDays(today, -i);
          get(iso).workouts.forEach(w => events.push({ m, iso, w, t: new Date(w.ts).getTime() || fromISO(iso).getTime() }));
        }
      });
      events.sort((a, b) => b.t - a.t);
      const feed = $g('groupFeed');
      if (!events.length) { feed.innerHTML = '<div class="chat-msg"><div style="color: var(--muted);">Még nincs edzés a csapatban. Legyél te az első! 💪</div></div>'; return; }
      feed.innerHTML = events.slice(0, 8).map((e, i) => {
        const time = e.iso === today ? new Date(e.t).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' }) : '';
        return `
          <div class="feed-item" style="--i:${i}">
            <div class="member-avatar">${esc(initialsOf(e.m.name))}</div>
            <div class="feed-text">
              <div><b>${esc(e.m.name)}${e.m.email === me ? ' (Ti)' : ''}</b> befejezte: ${esc(e.w.name)}</div>
              <small>${e.w.sets ? e.w.sets + ' sorozat · ' : ''}${e.w.minutes ? e.w.minutes + ' perc · ' : ''}${relDay(e.iso)}${time ? ' ' + time : ''}</small>
            </div>
          </div>`;
      }).join('');
    };

    // ---------- Kalória ma ----------
    const fmtN = (n) => Math.round(n).toLocaleString('hu-HU');
    const renderCalories = (group) => {
      const box = $g('groupCalories');
      if (!box) return;
      const today = todayISO();
      const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
      const sums = [];
      const rows = group.members.filter(m => !m.demo).sort((a, b) => (a.email === me ? -1 : b.email === me ? 1 : 0)).map(m => {
        const isMe = m.email === me;
        const sum = isMe ? FS.buildSummary(me) : (group.summaries || {})[m.email];
        const shared = sum && sum.kcal && (isMe || sum.public !== false);
        const head = `<span class="member-avatar">${esc(initialsOf(m.name))}</span>`;
        if (!shared) {
          return `<div class="cal-row muted">${head}<div class="cal-main"><div class="cal-top"><b>${esc(m.name)}${isMe ? ' <em>(Ti)</em>' : ''}</b><span>${sum ? 'Nem osztja meg' : 'Még nincs adat'}</span></div></div></div>`;
        }
        const target = sum.kcalTarget || 2100;
        const t = sum.kcal[today] || 0;
        const logged = days.filter(d => sum.kcal[d] > 0);
        const avg = logged.length ? logged.reduce((a, d) => a + sum.kcal[d], 0) / logged.length : 0;
        if (t > 0) sums.push(t);
        const p = Math.min(130, Math.round(t / target * 100));
        const spark = days.map(d => `<i class="${d === today ? 'today' : ''}" style="--h:${Math.min(100, Math.round((sum.kcal[d] || 0) / target * 100))}%"></i>`).join('');
        return `<div class="cal-row">${head}<div class="cal-main">
            <div class="cal-top"><b>${esc(m.name)}${isMe ? ' <em>(Ti)</em>' : ''}</b><span>${t > 0 ? `<strong>${fmtN(t)}</strong> / ${fmtN(target)} kcal` : 'Ma még nem naplózott'}</span></div>
            <div class="cal-bar ${p > 100 ? 'over' : ''}"><i style="--w:${Math.min(100, p)}%"></i></div>
            <div class="cal-meta"><small>${logged.length ? `7 napos átlag: ${fmtN(avg)} kcal · ${logged.length} napot naplózott` : 'A héten még nem naplózott'}</small><span class="cal-spark" aria-hidden="true">${spark}</span></div>
          </div></div>`;
      });
      box.innerHTML = rows.join('') || '<p class="empty-msg">Még nincs megosztott adat.</p>';
      const sub = $g('groupCalSub');
      if (sub) sub.textContent = sums.length ? `Átlag ma: ${fmtN(sums.reduce((a, b) => a + b, 0) / sums.length)} kcal` : '';
    };

    // ---------- „Most edznek” sáv ----------
    const renderLive = (group) => {
      const el = $g('groupLive');
      if (!el) return;
      const now = Date.now();
      const live = Object.entries(group.live || {}).filter(([, l]) => l && !l.ended && now - Date.parse(l.updatedAt) < 90 * 60000);
      if (!live.length) { el.hidden = true; el.innerHTML = ''; return; }
      el.hidden = false;
      el.innerHTML = '<div class="live-title"><span class="live-dot"></span> Most edznek</div>' + live.map(([email, l]) => `
        <div class="live-chip">
          <span class="member-avatar">${esc(initialsOf(l.name || '?'))}</span>
          <span class="live-info"><b>${esc(l.name || email)}${email === me ? ' (Ti)' : ''}</b><small>${esc(l.label || 'edz')}${l.progress != null ? ' · ' + Number(l.progress) + '%' : ''}</small></span>
          ${email !== me && l.planId != null && l.dayIndex != null ? `<a class="live-join" href="workout-detail.html?id=${encodeURIComponent(l.planId)}&start=${Number(l.dayIndex)}&join=${encodeURIComponent(email)}"><i data-lucide="user-plus"></i> Csatlakozom</a>` : ''}
          <i class="live-bar"><span style="--w:${Math.max(0, Math.min(100, Number(l.progress) || 0))}%"></span></i>
        </div>`).join('');
      if (window.lucide) window.lucide.createIcons();
    };

    // ---------- Üzenőfal ----------
    const renderChat = (group) => {
      const msgs = group.messages || [];
      groupChatMessages.innerHTML = msgs.length === 0
        ? '<div class="chat-msg"><div style="color: var(--muted);">Még nincs üzenet. Írj elsőként!</div></div>'
        : msgs.map(m => {
          const time = m.ts ? new Date(m.ts).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' }) : '';
          if (m.system) return `<div class="chat-msg system"><div>${esc(m.text)}</div>${time ? `<span class="chat-time">${time}</span>` : ''}</div>`;
          return `
            <div class="chat-msg ${m.email === me ? 'mine' : ''}">
              <div class="chat-author">${esc(m.author)}${time ? `<span class="chat-time">${time}</span>` : ''}</div>
              <div>${esc(m.text)}</div>
            </div>`;
        }).join('');
      groupChatMessages.scrollTop = groupChatMessages.scrollHeight;
    };

    // ---------- Fő megjelenítés ----------
    const renderGroup = () => {
      const group = FS.groupForUser(me);
      if (!group) {
        noGroupView.style.display = 'block';
        activeGroupView.style.display = 'none';
        return;
      }
      noGroupView.style.display = 'none';
      activeGroupView.style.display = 'block';

      curGroup = group;
      const plan = getAllWorkoutPlans()[group.planId] || group.planSnapshot || null;
      const planTitle = plan ? plan.title : 'Egyéni terv';

      myGroupName.textContent = group.name;
      myGroupDesc.textContent = group.desc || 'A közös cél a maximális fejlődés!';
      myGroupPlan.textContent = 'Közös terv: ' + planTitle;
      if (myGroupCode) myGroupCode.textContent = group.code;

      const todayEntry = plan && Array.isArray(plan.schedule) ? plan.schedule[(new Date().getDay() + 6) % 7] : null;
      const restToday = todayEntry && FS.isRestDay(todayEntry);
      groupTodayTitle.textContent = todayEntry ? 'Mai közös edzés: ' + todayEntry.name : 'Mai közös edzés: ' + planTitle;
      groupTodayText.textContent = todayEntry && Array.isArray(todayEntry.details)
        ? todayEntry.details.join(' · ')
        : 'Nézd meg a terv részleteit az edzés indításához.';
      groupStartBtn.href = 'workout-detail.html?id=' + encodeURIComponent(group.planId) + '&start=today&group=' + encodeURIComponent(group.id);
      groupStartBtn.firstChild.textContent = restToday ? 'Terv megnyitása ' : 'Mai edzés indítása ';

      renderLive(group);
      renderCalories(group);
      renderTeamGoal(group, plan);
      renderLeaderboard(group, plan);
      renderFeed(group, plan);
      renderChat(group);
      if (window.lucide) lucide.createIcons();
    };

    // ---------- Csoport létrehozása / csatlakozás ----------
    const joinGroupObj = (g) => {
      const me_ = g.members.find(m => m.email === me);
      if (!me_) g.members.push({ name: currentUser.name, email: me, role: 'member', joinedAt: new Date().toISOString() });
      FS.saveGroup(g);
      FS.setUserGroup(me, g.id);
      FS.postGroupSystem(me, `👋 ${currentUser.name} csatlakozott a csoporthoz.`, 'join');
    };

    if (createGroupForm) {
      createGroupForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $g('g-name').value.trim();
        const desc = $g('g-desc').value.trim();
        let planId = $g('g-plan').value;
        if (!name) return;

        if (planId === 'custom_new') {
          const customTitle = $g('g-custom-plan-title').value.trim() || (name + ' terv');
          const customText = $g('g-custom-exercises').value;
          planId = 'custom_' + Date.now();
          const customPlans = getCustomPlans();
          customPlans[planId] = {
            title: customTitle,
            subtitle: 'Csoportos edzésterv – ' + name,
            description: desc || ('A(z) ' + name + ' csoport saját edzésterve.'),
            image: 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?q=80&w=800&auto=format&fit=crop',
            schedule: getPresetSchedule('custom', customText)
          };
          localStorage.setItem('customWorkoutPlans', JSON.stringify(customPlans));
        }

        // Az egyéni terv a csoporttal együtt utazik, így a meghívott tagok is látják és el tudják indítani
        const snapshot = String(planId).startsWith('custom_') ? getAllWorkoutPlans()[planId] || null : null;
        const group = {
          id: FS.newGroupId(), code: FS.makeCode(), createdAt: new Date().toISOString(), metaTs: Date.now(),
          name, desc, planId, planSnapshot: snapshot, weeklyGoal: null, cheers: [], left: {}, live: {}, summaries: {},
          members: [{ name: currentUser.name, email: me, role: 'admin', joinedAt: new Date().toISOString() }],
          messages: []
        };
        FS.saveGroup(group);
        FS.setUserGroup(me, group.id);
        createGroupForm.reset();
        const extraFields = $g('newPlanGroupFields');
        if (extraFields) extraFields.style.display = 'none';
        groupModal.classList.remove('open');
        renderGroup();
        FS.toast('🎉 Csoport létrehozva! Meghívókód: ' + group.code);
      });
    }

    // Nyilvános csoportok
    document.querySelectorAll('.btn-join[data-name]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pub = FS.PUBLIC_GROUPS.find(p => p.id === btn.dataset.pub) || FS.PUBLIC_GROUPS.find(p => p.name === btn.dataset.name);
        const groups = FS.allGroups();
        let g;
        // Szerveres mód: a szerver adja hozzá a tagot, és közös példányt ad vissza
        const sync = window.FitSync;
        if (pub && sync && sync.enabled && sync.token() && await sync.available()) {
          btn.disabled = true;
          const seed = FS.ensurePublic(pub, {});
          const r = await sync.joinByCode(pub.code, seed);
          btn.disabled = false;
          if (r.ok) {
            FS.setUserGroup(me, r.group.id);
            renderGroup();
            FS.toast('Üdv a csoportban, ' + currentUser.name.split(' ')[0] + '! 👋');
            return;
          }
        }
        if (pub) { g = FS.ensurePublic(pub, groups); FS.saveAllGroups(groups); }
        else {
          g = { id: FS.newGroupId(), code: FS.makeCode(), createdAt: new Date().toISOString(), name: btn.dataset.name,
            desc: btn.dataset.desc || '', planId: btn.dataset.plan, weeklyGoal: null, cheers: [], members: [], messages: [] };
        }
        joinGroupObj(g);
        renderGroup();
        FS.toast('Üdv a csoportban, ' + currentUser.name.split(' ')[0] + '! 👋');
      });
    });

    // Meghívókód
    const joinCodeModal = $g('joinCodeModal');
    const joinCodeBtn = $g('joinCodeBtn');
    const joinCodeForm = $g('joinCodeForm');
    if (joinCodeBtn && joinCodeModal) {
      joinCodeBtn.addEventListener('click', () => { $g('joinCodeError').textContent = ''; joinCodeModal.classList.add('open'); setTimeout(() => $g('join-code').focus(), 50); });
      $g('closeJoinModalBtn').addEventListener('click', () => joinCodeModal.classList.remove('open'));
      joinCodeModal.addEventListener('click', (e) => { if (e.target === joinCodeModal) joinCodeModal.classList.remove('open'); });
    }
    if (joinCodeForm) {
      joinCodeForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = $g('join-code').value.trim().toUpperCase();
        const sync = window.FitSync;
        if (sync && sync.enabled && sync.token() && await sync.available()) {
          const pubSeed = FS.PUBLIC_GROUPS.find(p => p.code === code);
          const r = await sync.joinByCode(code, pubSeed ? FS.ensurePublic(pubSeed, {}) : undefined);
          if (r.ok) {
            FS.setUserGroup(me, r.group.id);
            joinCodeForm.reset(); joinCodeModal.classList.remove('open');
            renderGroup();
            FS.toast('Csatlakoztál: ' + r.group.name);
            return;
          }
          if (!r.offline) { $g('joinCodeError').textContent = r.error || 'Ilyen meghívókódú csoportot nem találtunk.'; return; }
        }
        const groups = FS.allGroups();
        FS.PUBLIC_GROUPS.forEach(p => FS.ensurePublic(p, groups)); // a nyilvános csoportok kódja is működjön
        const g = Object.values(groups).find(x => x.code === code);
        if (!g) { $g('joinCodeError').textContent = 'Ilyen meghívókódú csoportot nem találtunk ezen az eszközön. (A szerver nem érhető el, ezért csak a helyi csoportok közt kerestünk.)'; return; }
        FS.saveAllGroups(groups);
        joinGroupObj(g);
        joinCodeForm.reset();
        joinCodeModal.classList.remove('open');
        renderGroup();
        FS.toast('Csatlakoztál: ' + g.name);
      });
    }

    // Kilépés
    if (leaveGroupBtn) {
      leaveGroupBtn.addEventListener('click', () => {
        if (!confirm('Biztosan kilépsz a csoportból?')) return;
        const g = FS.groupForUser(me);
        if (g) {
          const wasAdmin = (g.members.find(m => m.email === me) || {}).role === 'admin';
          g.members = g.members.filter(m => m.email !== me);
          g.left = Object.assign({}, g.left, { [me]: new Date().toISOString() });
          if (g.live) delete g.live[me];
          if (g.summaries) delete g.summaries[me];
          const reals = g.members.filter(m => !m.demo);
          if (!g.public && reals.length === 0) {
            const all = FS.allGroups(); delete all[g.id]; FS.saveAllGroups(all);
          } else {
            if (wasAdmin && reals.length) reals[0].role = 'admin';
            g.messages = g.messages || [];
            g.messages.push({ system: true, kind: 'leave', author: 'Rendszer', actor: me, actorName: currentUser.name, text: `🚪 ${currentUser.name} kilépett a csoportból.`, ts: new Date().toISOString() });
            FS.saveGroup(g);
          }
        }
        FS.clearUserGroup(me);
        renderGroup();
      });
    }

    // Meghívókód másolása
    const copyCodeBtn = $g('copyCodeBtn');
    if (copyCodeBtn) {
      copyCodeBtn.addEventListener('click', async () => {
        const code = myGroupCode.textContent;
        try { await navigator.clipboard.writeText(code); }
        catch (err) {
          const ta = document.createElement('textarea'); ta.value = code; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); } catch (e2) { /* nem kritikus */ }
          ta.remove();
        }
        FS.toast('Meghívókód másolva: ' + code);
      });
    }

    // Üzenőfal küldés
    if (groupChatForm) {
      groupChatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = groupChatInput.value.trim();
        const group = FS.groupForUser(me);
        if (!text || !group) return;
        group.messages = group.messages || [];
        group.messages.push({ author: currentUser.name, email: me, text, kind: 'chat', ts: new Date().toISOString() });
        FS.saveGroup(group);
        groupChatInput.value = '';
        renderChat(group);
      });
    }

    // Időszak- és mutatóváltó
    const segHandler = (id, attr, setter) => {
      const el = $g(id);
      if (!el) return;
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        setter(b.dataset[attr]);
        el.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
        renderGroup();
      });
    };
    segHandler('periodSeg', 'period', v => { period = v; });
    segHandler('metricSeg', 'metric', v => { metric = v; });

    // Eredménytábla: tag kinyitása, szurkolás; cél módosítása
    const lb = $g('leaderboard');
    if (lb) {
      lb.addEventListener('click', (e) => {
        const cheer = e.target.closest('.cheer-btn');
        if (cheer && !cheer.disabled) {
          const g = FS.groupForUser(me);
          if (!g) return;
          const target = g.members.find(m => m.email === cheer.dataset.to);
          g.cheers = g.cheers || [];
          g.cheers.push({ from: me, to: cheer.dataset.to, day: todayISO() });
          if (!target || !target.demo) {
            g.messages = g.messages || [];
            g.messages.push({ system: true, kind: 'cheer', author: 'Rendszer', actor: me, actorName: currentUser.name, to: cheer.dataset.to, text: `💪 ${currentUser.name} szurkolt ${target ? target.name : 'egy csapattagnak'}!`, ts: new Date().toISOString() });
          }
          FS.saveGroup(g);
          FS.toast('💪 Szurkolás elküldve!');
          renderGroup();
          const again = lb.querySelector(`.lb-item[data-key="${CSS.escape(cheer.dataset.to)}"] .cheer-btn`);
          if (again) { again.classList.add('bounce'); }
          return;
        }
        const kick = e.target.closest('.kick-btn');
        if (kick) {
          const g = FS.groupForUser(me);
          if (!g || !iAmAdmin(g)) return;
          if (!confirm(`Eltávolítod ${kick.dataset.name} nevű tagot a csoportból?`)) return;
          g.members = g.members.filter(m => m.email !== kick.dataset.email);
          g.left = Object.assign({}, g.left, { [kick.dataset.email]: new Date().toISOString() });
          if (g.live) delete g.live[kick.dataset.email];
          if (g.summaries) delete g.summaries[kick.dataset.email];
          openMember = null;
          FS.saveGroup(g);
          FS.toast('Tag eltávolítva.');
          renderGroup();
          return;
        }
        const row = e.target.closest('.lb-row');
        if (!row) return;
        const item = row.closest('.lb-item');
        const willOpen = !item.classList.contains('open');
        lb.querySelectorAll('.lb-item.open').forEach(x => { x.classList.remove('open'); x.querySelector('.lb-row').setAttribute('aria-expanded', 'false'); });
        item.classList.toggle('open', willOpen);
        row.setAttribute('aria-expanded', String(willOpen));
        openMember = willOpen ? item.dataset.key : null;
      });
    }
    const teamGoalEl = $g('teamGoal');
    if (teamGoalEl) {
      teamGoalEl.addEventListener('click', (e) => {
        if (!e.target.closest('.goal-edit')) return;
        const g = FS.groupForUser(me);
        if (!g) return;
        const cur = Number(g.weeklyGoal) || Math.max(4, g.members.length * 2);
        const v = prompt('Hány edzés legyen a csapat heti célja?', cur);
        const n = Number(v);
        if (v && Number.isFinite(n) && n >= 1 && n <= 200) { g.weeklyGoal = Math.round(n); g.metaTs = Date.now(); FS.saveGroup(g); renderGroup(); }
      });
    }

    // Más fülön / fiókból érkező változások azonnali frissítése
    window.addEventListener('storage', (e) => { if (!e.key || e.key === 'fp_groups' || e.key.startsWith('workoutHistory_') || e.key.startsWith('calories_')) renderGroup(); });

    // Szerverről érkező csoportváltozás (új üzenet, tag, „most edz”) azonnali kirajzolása
    window.addEventListener('fp:groups-updated', renderGroup);
    if (window.FitSync) window.FitSync.startPolling(true);              // a csoportoldalon gyorsabban frissítünk
    renderGroup();
    FS.publishSummary(me);
  }

});