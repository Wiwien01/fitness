// Automatikus szerver-teszt:  node server/test.js
'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-'));
const PORT = 3900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: Object.assign({}, process.env, { PORT, FP_DATA_DIR: dir, FP_DB: path.join(dir, 't.db') }), stdio: ['ignore', 'pipe', 'inherit'] });

const call = async (method, p, body, token) => {
  const r = await fetch(base + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let passed = 0;
const ok = (name) => { passed++; console.log('  ✓ ' + name); };

(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/api/health'); break; } catch (e) { await wait(100); } }
  try {
    const a = await call('POST', '/api/register', { name: 'Anna Teszt', email: 'Anna@Test.hu', password: 'titok123' });
    assert.equal(a.status, 201); ok('regisztráció');
    assert.equal((await call('POST', '/api/register', { name: 'X', email: 'anna@test.hu', password: 'abcd1234' })).status, 409); ok('dupla e-mail tiltva');
    assert.equal((await call('POST', '/api/login', { email: 'anna@test.hu', password: 'rossz' })).status, 401); ok('rossz jelszó 401');
    const la = await call('POST', '/api/login', { email: 'anna@test.hu', password: 'titok123' });
    assert.equal(la.status, 200); const ta = la.body.token; ok('bejelentkezés');
    const b = await call('POST', '/api/register', { name: 'Bence Teszt', email: 'bence@test.hu', password: 'titok123' });
    const tb = b.body.token;
    assert.equal((await call('GET', '/api/kv')).status, 401); ok('token nélkül 401');

    // kv szinkron
    let r = await call('PUT', '/api/kv', { items: [{ key: 'calories_anna@test.hu', value: '[{"id":"1"}]', updatedAt: 1000 }, { key: 'evil key', value: 'x', updatedAt: 1 }] }, ta);
    assert.equal(r.body.results[0].accepted, true); assert.equal(r.body.results[1].accepted, false); ok('kv mentés + tiltott kulcs');
    r = await call('PUT', '/api/kv', { items: [{ key: 'calories_anna@test.hu', value: '[]', updatedAt: 500 }] }, ta);
    assert.equal(r.body.results[0].accepted, false); assert.equal(r.body.results[0].value, '[{"id":"1"}]'); ok('régebbi írás elutasítva (LWW)');
    // edzéselőzmény egyesítés
    await call('PUT', '/api/kv', { items: [{ key: 'workoutHistory_anna@test.hu', value: JSON.stringify([{ id: 'a', date: '2026-11-01T10:00:00Z', sets: 10, durationSec: 100 }]), updatedAt: 10 }] }, ta);
    r = await call('PUT', '/api/kv', { items: [{ key: 'workoutHistory_anna@test.hu', value: JSON.stringify([{ id: 'b', date: '2026-11-02T10:00:00Z', sets: 12, durationSec: 200 }]), updatedAt: 20 }] }, ta);
    assert.equal(JSON.parse(r.body.results[0].value).length, 2); ok('edzéselőzmény azonosító szerint egyesül');
    r = await call('GET', '/api/kv?since=0', null, ta);
    assert.ok(r.body.items.length >= 2); ok('kv lekérés');
    assert.equal((await call('GET', '/api/kv?since=0', null, tb)).body.items.length, 0); ok('más felhasználó adata nem látszik');

    // csoport
    const now = new Date().toISOString();
    const g = { id: 'g_test1', code: 'TESZT1', name: 'Teszt csoport', planId: '1', createdAt: now, metaTs: Date.now(), cheers: [], messages: [], members: [{ name: 'Anna Teszt', email: 'anna@test.hu', role: 'admin', joinedAt: now }] };
    r = await call('POST', '/api/groups/sync', { group: g }, ta);
    assert.equal(r.status, 200); ok('csoport létrehozása');
    assert.equal((await call('POST', '/api/groups/sync', { group: g }, tb)).status, 403); ok('nem tag nem írhat a csoportba');
    r = await call('POST', '/api/groups/join', { code: 'teszt1' }, tb);
    assert.equal(r.status, 200); assert.equal(r.body.group.members.length, 2); ok('csatlakozás meghívókóddal');
    assert.equal((await call('POST', '/api/groups/join', { code: 'NINCS99' }, tb)).status, 404); ok('ismeretlen kód 404');

    // Bence értesítést kap Anna üzenetéről, Anna a csatlakozásról
    let ga = (await call('GET', '/api/groups/mine', null, ta)).body.groups[0];
    ga.messages.push({ author: 'Anna Teszt', email: 'anna@test.hu', text: 'Sziasztok!', ts: new Date().toISOString(), kind: 'chat' });
    ga.messages.push({ system: true, kind: 'start', author: 'Rendszer', actor: 'anna@test.hu', actorName: 'Anna Teszt', text: 'Push nap', ts: new Date().toISOString() });
    ga.live = { 'anna@test.hu': { name: 'Anna Teszt', updatedAt: new Date().toISOString(), progress: 10 } };
    r = await call('POST', '/api/groups/sync', { group: ga }, ta);
    assert.equal(r.status, 200);
    let nb = (await call('GET', '/api/notifications?since=0', null, tb)).body.items;
    assert.ok(nb.some(n => n.kind === 'group_chat') && nb.some(n => n.kind === 'group_start')); ok('csoportértesítések a másik tagnak');
    let na = (await call('GET', '/api/notifications?since=0', null, ta)).body.items;
    assert.ok(na.some(n => n.kind === 'group_join') && !na.some(n => n.kind === 'group_chat')); ok('a küldő nem kap saját üzenetet értesítésként');
    r = await call('GET', '/api/groups/mine', null, tb);
    assert.ok(r.body.groups[0].live['anna@test.hu']); ok('„most edz” jelzés megjelenik a többieknek');

    // kilépés
    let gb = r.body.groups[0];
    gb.members = gb.members.filter(m => m.email !== 'bence@test.hu'); gb.left = { 'bence@test.hu': new Date().toISOString() };
    r = await call('POST', '/api/groups/sync', { group: gb }, tb);
    assert.equal(r.body.left, true); ok('kilépés');
    assert.equal((await call('GET', '/api/groups/mine', null, tb)).body.groups.length, 0); ok('kilépés után nincs csoport');
    assert.equal((await call('POST', '/api/groups/join', { code: 'TESZT1' }, tb)).body.group.members.length, 2); ok('újracsatlakozás kilépés után');

    // push
    assert.ok((await call('GET', '/api/push/key')).body.publicKey.length > 60); ok('VAPID kulcs');
    const sub = await call('POST', '/api/push/subscribe', { endpoint: 'https://127.0.0.1:1/none', secret: 'x'.repeat(24) }, ta);
    assert.equal(sub.status, 200);
    await call('POST', '/api/push/test', {}, ta);
    const p = await call('GET', `/api/push/pending?sub=${sub.body.id}&secret=${'x'.repeat(24)}`);
    assert.ok(p.body.items.some(n => n.kind === 'system')); ok('push – függő értesítések lekérése');
    assert.equal((await call('GET', `/api/push/pending?sub=${sub.body.id}&secret=rossz`)).status, 403); ok('push – rossz titok 403');

    // statikus
    assert.equal((await fetch(base + '/login.html')).status, 200); assert.equal((await fetch(base + '/server/server.js')).status, 404); assert.equal((await fetch(base + '/data/vapid.json')).status, 404); ok('statikus fájlok; szerverkód/adat nem elérhető');
    console.log(`\nMinden teszt sikeres (${passed}).`);
  } catch (e) { console.error('\n✗ HIBA:', e.message, '\n', e.stack.split('\n').slice(1, 4).join('\n')); process.exitCode = 1; }
  finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
})();
