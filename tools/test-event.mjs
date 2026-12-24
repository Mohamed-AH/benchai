// Tests for functions/api/event.js (the visitor statistics endpoint): node tools/test-event.mjs
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/event.js';

const SITE = 'https://imamabdulaziz.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1';

function fakeEnv() {
  const points = [], sql = [];
  return {
    points, sql,
    STATS: { writeDataPoint: p => points.push(p) },
    FEEDBACK: { prepare: q => ({ bind: (...args) => ({ run: async () => { sql.push({ q, args }); } }) }) },
  };
}
const call = (env, body, headers = {}) => onRequestPost({
  env,
  request: Object.assign(new Request(`${SITE}/api/event`, {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'User-Agent': UA, Origin: SITE, ...headers },
  }), { cf: { country: 'SA' } }),
});

let env = fakeEnv();
let r = await call(env, { e: 'view', p: '/en/chapters/05-riyadh', l: 'en', s: 'google.com' });
assert.equal(r.status, 204);
assert.deepEqual(env.points[0], { indexes: ['view'], blobs: ['view', '/en/chapters/05-riyadh', 'en', 'phone', 'SA', 'google.com', '', ''], doubles: [0] });

for (const ok of [
  { e: 'depth', p: '/ar/chapters/01-writing-history', l: 'ar', v: 75 },
  { e: 'time', p: '/en/', l: 'en', v: 42 },
  { e: 'link', p: '/en/', l: 'en', d: '/en/chapters/02-early-life', x: 'pager' },
  { e: 'map', p: '/en/timeline', l: 'en', d: 'year' },
  { e: 'notfound', p: '/en/old-page', l: 'en' },
  { e: 'install', p: '/ar/', l: 'ar' },
]) assert.equal((await call(env, ok)).status, 204, JSON.stringify(ok));
assert.equal(env.points.length, 7);

for (const bad of [
  { e: 'nope', p: '/en/', l: 'en' },
  { e: 'view', p: 'https://evil.example/', l: 'en' },
  { e: 'view', p: '/en/', l: 'fr' },
  { e: 'view', p: '/en/', l: 'en', s: '<script>' },
  { e: 'depth', p: '/en/', l: 'en', v: 33 },
  { e: 'time', p: '/en/', l: 'en', v: 99999 },
  { e: 'link', p: '/en/', l: 'en', d: '/x', x: 'somewhere' },
  { e: 'map', p: '/en/', l: 'en', d: 'explode' },
  { e: 'useful', p: '/en/', l: 'en', v: 2 },
  { e: 'note', p: '/en/', l: 'en', t: 'not-a-token', n: 'hello' },
  { e: 'note', p: '/en/', l: 'en', t: crypto.randomUUID(), n: 'x'.repeat(301) },
]) assert.equal((await call(env, bad)).status, 400, JSON.stringify(bad));
assert.equal((await call(env, 'not json')).status, 400);
assert.equal((await call(env, 'x'.repeat(3000))).status, 413);
assert.equal((await call(env, { e: 'view', p: '/en/', l: 'en' }, { Origin: 'https://evil.example' })).status, 403);
assert.equal((await call(env, { e: 'view', p: '/en/', l: 'en' }, { 'User-Agent': 'Googlebot/2.1' })).status, 204);
assert.equal(env.points.length, 7, 'refused events and bots are not stored');

// Useful? answer, then its note
r = await call(env, { e: 'useful', p: '/en/chapters/05-riyadh', l: 'en', v: 1 });
assert.equal(r.status, 200);
const { t } = await r.json();
assert.match(t, /^[0-9a-f-]{36}$/);
assert.match(env.sql[0].q, /^INSERT INTO feedback/);
assert.deepEqual(env.sql[0].args, ['/en/chapters/05-riyadh', 'en', 1, t]);
assert.equal((await call(env, { e: 'note', p: '/en/chapters/05-riyadh', l: 'en', t, n: '  Please add a map of the route.  ' })).status, 204);
assert.match(env.sql[1].q, /^UPDATE feedback SET note/);
assert.deepEqual(env.sql[1].args, ['Please add a map of the route.', t]);

// without bindings it still answers, and stores nothing
assert.equal((await call({}, { e: 'useful', p: '/en/', l: 'en', v: 0 })).status, 204);
assert.equal((await call({}, { e: 'view', p: '/en/', l: 'en' })).status, 204);

console.log('event endpoint: all tests passed');
