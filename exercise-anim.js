// ==========================================
// GYAKORLAT-ANIMÁCIÓK
// Egyszerű, vektoros alak (SVG), amely két kulcspózt között mozog. A végtagok hossza mindig
// állandó (kétcsontos IK), ezért a mozdulat természetes. Nincs külső kép vagy videó, offline is működik.
// Használat: const a = ExerciseAnim.mount(elem, 'Guggolás'); ... a.destroy();
//            ExerciseAnim.has('Guggolás') -> igaz/hamis
// ==========================================
(() => {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const L = { torso: 44, ua: 26, fa: 24, th: 38, sh: 38, head: 9, neck: 14 };
  const FLOOR = 147;
  const AY = 142;                       // a boka magassága álló helyzetben
  const rad = (d) => d * Math.PI / 180;
  const dir = (deg) => [Math.cos(rad(deg)), Math.sin(rad(deg))];

  // Kétcsontos végtag: a gyökértől a célig, a „könyök/térd” az egyik oldalra hajlik
  const ik = (a, b, l1, l2, side) => {
    let dx = b[0] - a[0], dy = b[1] - a[1];
    let d = Math.hypot(dx, dy) || 0.001;
    const max = l1 + l2 - 0.05;
    const ux = dx / d, uy = dy / d;
    const dd = Math.min(Math.max(d, 4), max);
    const end = [a[0] + ux * dd, a[1] + uy * dd];
    const x = (dd * dd + l1 * l1 - l2 * l2) / (2 * dd);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const mid = [a[0] + ux * x + (-uy) * h * side, a[1] + uy * x + ux * h * side];
    return { mid, end };
  };

  // ---------- Oldalnézeti alak ----------
  // A pózok: hip[x,y], torso(°), foot/foot2[x,y] (boka), ks/ks2 (térd oldala), hand[x,y] vagy handRel[dx,dy] (vállhoz képest), es (könyök oldala), footAng(°)
  const P = (o) => Object.assign({ torso: -90, ks: -1, ks2: -1, es: 1, footAng: 0, headTilt: 0 }, o);
  const STAND = { hip: [110, 68], foot: [110, AY], foot2: [104, AY] };

  const side = {
    squat: {
      label: 'Guggolás', cue: ['Álló helyzet', 'Mélyen lent'],
      poses: [P({ ...STAND, torso: -88, handRel: [10, 6] }), P({ hip: [86, 106], torso: -62, foot: [112, AY], foot2: [106, AY], handRel: [10, 6] })],
      props: [{ t: 'plate', at: 'shoulder', dx: -5, dy: 0, r: 9 }]
    },
    bench: {
      label: 'Fekvenyomás', vb: '12 34 200 126', cue: ['Kar nyújtva', 'Rúd a mellkason'],
      poses: [
        P({ hip: [92, 101], torso: 180, foot: [128, AY], foot2: [122, AY], hand: [50, 52] }),
        P({ hip: [92, 101], torso: 180, foot: [128, AY], foot2: [122, AY], hand: [52, 96] })
      ],
      props: [{ t: 'bench', x1: 24, x2: 112, y: 110 }, { t: 'plate', at: 'hand', r: 10 }]
    },
    deadlift: {
      label: 'Felhúzás', cue: ['Felállva', 'Rúd a földnél'],
      poses: [P({ ...STAND, torso: -88, handRel: [4, 50] }), P({ hip: [84, 104], torso: -30, foot: [112, AY], foot2: [106, AY], handRel: [0, 50] })],
      props: [{ t: 'plate', at: 'hand', r: 13 }]
    },
    row: {
      label: 'Evezés', cue: ['Kar lógatva', 'Húzás a hasig'],
      poses: [
        P({ hip: [86, 86], torso: -22, foot: [110, AY], foot2: [104, AY], handRel: [0, 50] }),
        P({ hip: [86, 86], torso: -22, foot: [110, AY], foot2: [104, AY], hand: [112, 92] })
      ],
      props: [{ t: 'plate', at: 'hand', r: 9 }]
    },
    ohp: {
      label: 'Vállnyomás', cue: ['Váll magasságában', 'Fej fölött kinyújtva'],
      poses: [P({ ...STAND, handRel: [10, -6] }), P({ ...STAND, handRel: [3, -48] })],
      props: [{ t: 'plate', at: 'hand', r: 8 }]
    },
    pullup: {
      label: 'Húzódzkodás', cue: ['Függés', 'Áll a rúd felett'], floor: false,
      poses: [
        P({ hip: [112, 66], foot: [108, 134], foot2: [102, 132], footAng: 70, hand: [118, -24] }),
        P({ hip: [114, 28], foot: [110, 96], foot2: [104, 94], footAng: 70, hand: [118, -24] })
      ],
      props: [{ t: 'bar', x1: 92, x2: 146, y: -26 }]
    },
    curl: {
      label: 'Bicepsz-hajlítás', cue: ['Kar lent', 'Súly a vállnál'],
      poses: [P({ ...STAND, handRel: [3, 50] }), P({ ...STAND, handRel: [14, 5] })],
      props: [{ t: 'dumbbell', at: 'hand' }]
    },
    pushdown: {
      label: 'Tricepsz-letolás', cue: ['Alkar felfelé', 'Kar kinyújtva'],
      poses: [P({ ...STAND, handRel: [16, 11] }), P({ ...STAND, handRel: [2, 50] })],
      props: [{ t: 'cable', from: [136, -26] }]
    },
    facepull: {
      label: 'Arcrahúzás', cue: ['Kar előre', 'Kötél az arcnál, könyök fent'],
      poses: [P({ ...STAND, es: -1, handRel: [48, 2] }), P({ ...STAND, es: -1, handRel: [9, -5] })],
      props: [{ t: 'cable', from: [196, 22] }]
    },
    lunge: {
      label: 'Kitörés', cue: ['Álló helyzet', 'Mélyen lent'],
      poses: [
        P({ hip: [110, 68], foot: [114, AY], foot2: [106, AY], handRel: [2, 48] }),
        P({ hip: [108, 108], torso: -88, foot: [146, AY], foot2: [64, 140], ks2: -1, handRel: [2, 48] })
      ],
      props: [{ t: 'dumbbell', at: 'hand' }]
    },
    calf: {
      label: 'Vádliemelés', cue: ['Talpon', 'Lábujjhegyen'],
      poses: [
        P({ hip: [110, 68], foot: [110, AY], foot2: [104, AY], handRel: [2, 48] }),
        P({ hip: [111, 59], foot: [110, 133], foot2: [104, 133], footAng: 38, handRel: [2, 48] })
      ],
      props: []
    },
    plank: {
      label: 'Plank', vb: '8 78 200 80', cue: ['Tartás', 'Tartás'], tempo: { a: 2.2, h: 0.2, b: 2.2 },
      poses: [
        P({ hip: [96, 124], torso: -15, foot: [26, 140], foot2: [22, 140], footAng: 60, hand: [162, 140] }),
        P({ hip: [96, 121], torso: -15, foot: [26, 140], foot2: [22, 140], footAng: 60, hand: [162, 140] })
      ],
      props: []
    },
    crunch: {
      label: 'Felülés / has', vb: '36 82 140 76', cue: ['Fekve', 'Felcsavarva'],
      poses: [
        P({ hip: [118, 140], torso: 180, foot: [150, AY], foot2: [146, AY], handRel: [-12, -6] }),
        P({ hip: [118, 140], torso: 218, foot: [150, AY], foot2: [146, AY], handRel: [-12, -6] })
      ],
      props: []
    },
    pushup: {
      label: 'Fekvőtámasz', vb: '8 74 190 84', cue: ['Kar nyújtva', 'Mellkas lent'],
      poses: [
        P({ hip: [100, 106], torso: -16, foot: [34, 140], foot2: [30, 140], footAng: 60, hand: [146, 142] }),
        P({ hip: [100, 128], torso: -8, foot: [34, 140], foot2: [30, 140], footAng: 60, hand: [146, 142] })
      ],
      props: []
    }
  };

  // ---------- Szemből nézeti alak ----------
  // arm: a kar elemelése a testtől (0° = lent, 90° = vízszintes, 170° = fej fölött)
  const front = {
    lateral: { label: 'Oldalemelés', cue: ['Kar lent', 'Vállmagasságban'], poses: [{ arm: 8, spread: 5, y: 0, tilt: 0 }, { arm: 88, spread: 5, y: 0, tilt: 0 }], dumbbell: true },
    jack: { label: 'Kardió', cue: ['Zárt', 'Nyitott'], tempo: { a: 0.45, h: 0.05, b: 0.45 }, poses: [{ arm: 10, spread: 5, y: 0, tilt: 0 }, { arm: 165, spread: 22, y: -5, tilt: 0 }] },
    mobility: { label: 'Mobilitás / nyújtás', cue: ['Balra', 'Jobbra'], tempo: { a: 2.4, h: 0.3, b: 2.4 }, poses: [{ arm: 168, spread: 9, y: 0, tilt: -14 }, { arm: 168, spread: 9, y: 0, tilt: 14 }] }
  };

  // ---------- Név -> animáció ----------
  const MAP = [
    [/fekvőtámasz|fekvotamasz|push-?up|tolódzkod/i, 'pushup'],
    [/fekvenyom|pados|bench|mellről nyom|mellrol nyom|ferde/i, 'bench'],
    [/guggol|squat|lábtol|labtol|leg press/i, 'squat'],
    [/román|roman|felhúz|felhuz|deadlift|rdl|kettlebell|swing/i, 'deadlift'],
    [/evez|row/i, 'row'],
    [/arcrahúz|arcrahuz|face ?pull/i, 'facepull'],
    [/vállból|vallbol|vállnyom|vallnyom|overhead|ohp|katonai/i, 'ohp'],
    [/húzódzkod|huzodzkod|pull-?up|chin-?up|lehúz|lehuz|mellhez/i, 'pullup'],
    [/oldalemel|lateral/i, 'lateral'],
    [/bicepsz|kalapács|kalapacs|curl/i, 'curl'],
    [/tricepsz|letolás|letolas|pushdown|koponya/i, 'pushdown'],
    [/kitörés|kitores|lunge|fellépés|fellepes/i, 'lunge'],
    [/vádli|vadli|calf/i, 'calf'],
    [/plank|deszka/i, 'plank'],
    [/\bhas|crunch|core|felülés|felules|lábemel|labemel/i, 'crunch'],
    [/nyújt|nyujt|mobil|rotátor|rotator|glute|kagyló|kagylo|gumiszalag|henger|smr|egyensúly|egyensuly/i, 'mobility'],
    [/kardió|kardio|kötélugr|kotelugr|ugró|ugro|jack|zóna|zona|séta|seta/i, 'jack']
  ];
  const idFor = (name) => { const m = MAP.find(([re]) => re.test(String(name))); return m ? m[1] : null; };
  const defOf = (id) => side[id] || front[id] || null;

  // ---------- Interpoláció ----------
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const mixVec = (a, b, t) => (a && b ? [lerp(a[0], b[0], t), lerp(a[1], b[1], t)] : (a || b));
  const mixPose = (A, B, t) => {
    const o = Object.assign({}, A);
    ['torso', 'footAng', 'headTilt', 'arm', 'spread', 'y', 'tilt'].forEach(k => { if (A[k] !== undefined) o[k] = lerp(A[k], B[k] !== undefined ? B[k] : A[k], t); });
    ['hip', 'foot', 'foot2', 'hand', 'handRel'].forEach(k => { if (A[k] || B[k]) o[k] = mixVec(A[k], B[k], t); });
    return o;
  };

  // ---------- Rajzolás ----------
  const el = (name, attrs, parent) => {
    const e = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(e);
    return e;
  };
  const pts = (arr) => arr.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');

  const build = (svg, def) => {
    svg.innerHTML = '';
    const g = {};
    g.root = el('g', {}, svg);
    if (def.front) {
      g.body = el('g', { class: 'fa-body' }, g.root);
      return g;
    }
    // háttér: padló és kellékek
    if (def.floor !== false) el('line', { x1: 8, y1: FLOOR + 2, x2: 232, y2: FLOOR + 2, class: 'fa-floor' }, g.root);
    (def.props || []).forEach(p => {
      if (p.t === 'bench') {
        el('line', { x1: p.x1 + 8, y1: p.y + 4, x2: p.x1 + 8, y2: FLOOR, class: 'fa-prop' }, g.root);
        el('line', { x1: p.x2 - 8, y1: p.y + 4, x2: p.x2 - 8, y2: FLOOR, class: 'fa-prop' }, g.root);
        el('line', { x1: p.x1, y1: p.y, x2: p.x2, y2: p.y, class: 'fa-prop fa-pad' }, g.root);
      } else if (p.t === 'bar') {
        el('line', { x1: p.x1, y1: p.y, x2: p.x2, y2: p.y, class: 'fa-prop fa-pad' }, g.root);
      } else if (p.t === 'cable') {
        el('circle', { cx: p.from[0], cy: p.from[1], r: 4, class: 'fa-pulley' }, g.root);
        g.cable = el('line', { class: 'fa-cable', x1: p.from[0], y1: p.from[1], x2: p.from[0], y2: p.from[1] }, g.root);
      }
    });
    g.leg2 = el('polyline', { class: 'fa-limb fa-far' }, g.root);
    g.shoe2 = el('line', { class: 'fa-limb fa-far' }, g.root);
    g.arm2 = el('polyline', { class: 'fa-limb fa-far' }, g.root);
    g.torso = el('line', { class: 'fa-limb fa-torso' }, g.root);
    g.leg = el('polyline', { class: 'fa-limb' }, g.root);
    g.shoe = el('line', { class: 'fa-limb' }, g.root);
    g.arm = el('polyline', { class: 'fa-limb fa-arm' }, g.root);
    g.head = el('circle', { r: L.head, class: 'fa-head' }, g.root);
    g.weights = [];
    (def.props || []).forEach(p => {
      if (p.t === 'plate') g.weights.push({ p, e: el('circle', { r: p.r, class: 'fa-plate' }, g.root) });
      if (p.t === 'dumbbell') g.weights.push({ p, e: el('g', { class: 'fa-db' }, g.root) });
    });
    g.weights.forEach(w => { if (w.p.t === 'dumbbell') { el('line', { x1: -7, y1: 0, x2: 7, y2: 0, class: 'fa-db-bar' }, w.e); el('circle', { cx: -7, cy: 0, r: 4.5, class: 'fa-plate' }, w.e); el('circle', { cx: 7, cy: 0, r: 4.5, class: 'fa-plate' }, w.e); } });
    return g;
  };

  const drawSide = (g, def, pose) => {
    const hip = pose.hip;
    const td = dir(pose.torso);
    const shoulder = [hip[0] + td[0] * L.torso, hip[1] + td[1] * L.torso];
    const headC = [shoulder[0] + td[0] * L.neck, shoulder[1] + td[1] * L.neck];
    const legs = (foot, ks) => {
      const r = ik(hip, foot, L.th, L.sh, ks);
      return { poly: [hip, r.mid, r.end], ankle: r.end };
    };
    const l1 = legs(pose.foot, pose.ks);
    const l2 = legs(pose.foot2 || pose.foot, pose.ks2);
    const shoe = (ankle) => {
      const d = dir(pose.footAng);
      return [[ankle[0] - 3 * d[0], ankle[1] - 3 * d[1]], [ankle[0] + 15 * d[0], ankle[1] + 15 * d[1]]];
    };
    const hand = pose.hand ? pose.hand : [shoulder[0] + pose.handRel[0], shoulder[1] + pose.handRel[1]];
    const ar = ik(shoulder, hand, L.ua, L.fa, pose.es);
    const sh1 = shoe(l1.ankle), sh2 = shoe(l2.ankle);

    g.leg2.setAttribute('points', pts(l2.poly)); g.leg.setAttribute('points', pts(l1.poly));
    g.shoe.setAttribute('x1', sh1[0][0]); g.shoe.setAttribute('y1', sh1[0][1]); g.shoe.setAttribute('x2', sh1[1][0]); g.shoe.setAttribute('y2', sh1[1][1]);
    g.shoe2.setAttribute('x1', sh2[0][0]); g.shoe2.setAttribute('y1', sh2[0][1]); g.shoe2.setAttribute('x2', sh2[1][0]); g.shoe2.setAttribute('y2', sh2[1][1]);
    g.torso.setAttribute('x1', hip[0]); g.torso.setAttribute('y1', hip[1]); g.torso.setAttribute('x2', shoulder[0]); g.torso.setAttribute('y2', shoulder[1]);
    const armPts = [shoulder, ar.mid, ar.end];
    g.arm.setAttribute('points', pts(armPts)); g.arm2.setAttribute('points', pts([[shoulder[0] - 4, shoulder[1]], [ar.mid[0] - 4, ar.mid[1]], [ar.end[0] - 4, ar.end[1]]]));
    g.head.setAttribute('cx', headC[0]); g.head.setAttribute('cy', headC[1]);
    g.weights.forEach(w => {
      const at = w.p.at === 'shoulder' ? [shoulder[0] + (w.p.dx || 0), shoulder[1] + (w.p.dy || 0)] : ar.end;
      if (w.p.t === 'plate') { w.e.setAttribute('cx', at[0]); w.e.setAttribute('cy', at[1]); }
      else w.e.setAttribute('transform', `translate(${at[0].toFixed(1)} ${at[1].toFixed(1)})`);
    });
    if (g.cable) { g.cable.setAttribute('x2', ar.end[0]); g.cable.setAttribute('y2', ar.end[1]); }
  };

  const drawFront = (g, def, pose) => {
    const cx = 120, hipY = 92 + pose.y, neckY = hipY - 46;
    g.body.innerHTML = '';
    const rot = el('g', { transform: `rotate(${pose.tilt} ${cx} ${hipY})` }, g.body);
    const limb = (cls, points) => el('polyline', { class: 'fa-limb ' + cls, points: pts(points) }, g.body);
    // lábak
    const sp = pose.spread;
    limb('', [[cx - 6, hipY], [cx - 6 - sp * 0.7, hipY + 38], [cx - 6 - sp * 1.2, hipY + 74 - Math.max(0, -pose.y)]]);
    limb('', [[cx + 6, hipY], [cx + 6 + sp * 0.7, hipY + 38], [cx + 6 + sp * 1.2, hipY + 74 - Math.max(0, -pose.y)]]);
    // törzs + fej + kar (a törzs dőlésével együtt)
    el('line', { x1: cx, y1: hipY, x2: cx, y2: neckY, class: 'fa-limb fa-torso' }, rot);
    el('circle', { cx, cy: neckY - L.neck + 2, r: L.head, class: 'fa-head' }, rot);
    el('line', { x1: cx - 13, y1: neckY + 2, x2: cx + 13, y2: neckY + 2, class: 'fa-limb' }, rot);
    [-1, 1].forEach(s => {
      const a = rad(pose.arm), bend = rad(Math.max(0, pose.arm - 6));
      const sx = cx + s * 13, sy = neckY + 2;
      const ex = sx + s * Math.sin(a) * L.ua, ey = sy + Math.cos(a) * L.ua;
      const hx = ex + s * Math.sin(bend) * L.fa, hy = ey + Math.cos(bend) * L.fa;
      el('polyline', { class: 'fa-limb', points: pts([[sx, sy], [ex, ey], [hx, hy]]) }, rot);
      if (def.dumbbell) {
        const d = el('g', { class: 'fa-db', transform: `translate(${hx.toFixed(1)} ${hy.toFixed(1)})` }, rot);
        el('line', { x1: -7, y1: 0, x2: 7, y2: 0, class: 'fa-db-bar' }, d); el('circle', { cx: -7, cy: 0, r: 4.5, class: 'fa-plate' }, d); el('circle', { cx: 7, cy: 0, r: 4.5, class: 'fa-plate' }, d);
      }
    });
    el('line', { x1: 8, y1: FLOOR + 2, x2: 232, y2: FLOOR + 2, class: 'fa-floor' }, g.root);
  };

  const draw = (svg, g, def, t) => {
    const A = def.poses[0], B = def.poses[1];
    const pose = mixPose(A, B, ease(t));
    if (def.front) drawFront(g, def, pose); else drawSide(g, def, pose);
  };

  // ---------- Mount ----------
  const reduced = () => (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.dataset.motion === 'reduced';

  const mount = (host, name, opts = {}) => {
    const id = idFor(name);
    const base = defOf(id);
    if (!base) return null;
    const def = Object.assign({ tempo: { a: 1.6, h: 0.35, b: 1.2 }, front: !!front[id] }, base);
    host.innerHTML = '';
    host.classList.add('fa-host');

    const makeSvg = () => el('svg', { viewBox: def.vb || '30 -34 180 186', class: 'fa-svg', role: 'img', 'aria-label': `${def.label} – mozdulat-animáció` });
    const svg = makeSvg();
    const caption = document.createElement('div');
    caption.className = 'fa-caption';
    caption.innerHTML = `<span class="fa-step" data-i="0">${def.cue[0]}</span><i class="fa-bar"><b></b></i><span class="fa-step" data-i="1">${def.cue[1]}</span>`;
    const stateless = opts.still || reduced();

    let raf = 0, stopped = false;
    if (stateless) {
      // csökkentett mozgás: a két végpozíció egymás mellett
      host.classList.add('fa-still');
      const wrap = document.createElement('div'); wrap.className = 'fa-pair';
      [0, 1].forEach(i => {
        const s = makeSvg(); const g = build(s, def); draw(s, g, def, i); wrap.appendChild(s);
      });
      host.appendChild(wrap);
      host.appendChild(caption);
      return { destroy() { host.innerHTML = ''; } };
    }

    const g = build(svg, def);
    host.appendChild(svg);
    host.appendChild(caption);
    const bar = caption.querySelector('.fa-bar b');
    const steps = caption.querySelectorAll('.fa-step');
    const { a, h, b } = def.tempo;
    const total = a + h + h + b;
    let t0 = performance.now();

    const frame = (now) => {
      if (stopped) return;
      if (document.hidden) { raf = requestAnimationFrame(frame); t0 = now - ((now - t0) % (total * 1000)); return; }
      const s = ((now - t0) / 1000) % total;
      let t, ph;
      if (s < a) { t = s / a; ph = 0; }
      else if (s < a + h) { t = 1; ph = 1; }
      else if (s < a + h + b) { t = 1 - (s - a - h) / b; ph = 1; }
      else { t = 0; ph = 0; }
      draw(svg, g, def, t);
      bar.style.width = (t * 100).toFixed(1) + '%';
      steps[0].classList.toggle('on', ph === 0 && t < 0.5 || (ph === 1 && t < 0.5));
      steps[1].classList.toggle('on', t >= 0.5);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return { destroy() { stopped = true; cancelAnimationFrame(raf); host.innerHTML = ''; } };
  };

  window.ExerciseAnim = { mount, has: (name) => !!defOf(idFor(name)), idFor, _defs: { side, front }, _draw: { build, draw } };
})();
