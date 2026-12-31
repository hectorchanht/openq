// OpenQ auth worker — the HTTP layer this repo owns around the auth lib:
// CORS allow-list, magic-link redeem, bad input, unauthenticated reads.
// auth.test.mjs covers the sign-in and claim flows themselves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { normalizeAlias } from '../src/index.js';
import { makeTestDb } from './d1shim.mjs';

const APP = 'https://openq.dawnstudio.app';

function makeEnv(extra = {}) {
  const sent = [];
  const env = {
    ACCOUNTS_DB: makeTestDb(),
    RESEND_API_KEY: 're_test_dummy',
    MAILER: async (msg) => { sent.push(msg); return true; },
    ...extra,
  };
  return { env, sent };
}

function call(env, path, { method = 'POST', body, raw, token, origin = APP } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  return worker.fetch(new Request(`https://auth.openq.test${path}`, {
    method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined),
  }), env);
}

test('CORS: only the app origins may read answers, errors included', async () => {
  const { env } = makeEnv();
  for (const origin of [APP, 'https://openq.hectorchan.com', 'http://localhost:3000']) {
    const pre = await call(env, '/auth/session', { method: 'OPTIONS', origin });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), origin);
    assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
  }
  for (const origin of ['https://evil.example', `${APP}.evil.example`, 'null', '']) {
    const res = await call(env, '/auth/session', { method: 'GET', origin });
    assert.equal(res.headers.get('access-control-allow-origin'), null, origin);
    assert.equal(res.headers.get('vary'), 'Origin');
  }
  const refused = await call(env, '/auth/claim', { body: { alias: 'x1' } });
  assert.equal(refused.status, 401);
  assert.equal(refused.headers.get('access-control-allow-origin'), APP, 'the app can read a refusal');
});

test('CORS: APP_ORIGINS replaces the default list', async () => {
  const { env } = makeEnv({ APP_ORIGINS: ' https://a.example , https://b.example ' });
  const allow = async (origin) => (await call(env, '/health', { method: 'GET', origin })).headers.get('access-control-allow-origin');
  assert.equal(await allow('https://b.example'), 'https://b.example');
  assert.equal(await allow(APP), null);
});

test('the emailed link opens the web app, never this worker or the caller\'s origin', async () => {
  const { env, sent } = makeEnv();
  await call(env, '/auth/request-link', { body: { email: 'a@example.com' }, origin: 'https://evil.example' });
  const links = sent[0].text.match(/https?:\/\/\S+token=\S+/g);
  assert.ok(links?.length > 0);
  for (const l of links) assert.ok(l.startsWith(`${APP}/auth/magic?token=`), l);
});

test('magic link: signs in once, a second use and junk are refused', async () => {
  const { env, sent } = makeEnv();
  await call(env, '/auth/request-link', { body: { email: 'a@example.com' } });
  const token = /token=([^\s&"]+)/.exec(sent[0].text)[1];
  const res = await call(env, '/auth/verify', { body: { token } });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.user.email, 'a@example.com');
  const session = await call(env, '/auth/session', { method: 'GET', token: data.token });
  assert.equal((await session.json()).user.email, 'a@example.com');
  for (const body of [{ token }, { token: 'junk' }, {}]) {
    const again = await call(env, '/auth/verify', { body });
    assert.equal(again.status, 400);
    assert.deepEqual(await again.json(), { ok: false, err: 'invalid-token' });
  }
});

test('no mail key: request-link says not-configured instead of pretending to send', async () => {
  const { env } = makeEnv({ RESEND_API_KEY: undefined, MAILER: undefined });
  const res = await call(env, '/auth/request-link', { body: { email: 'a@example.com' } });
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { ok: false, err: 'not-configured' });
});

test('malformed bodies are a 400, never a crash', async () => {
  const { env, sent } = makeEnv();
  for (const path of ['/auth/request-link', '/auth/verify', '/auth/verify-code']) {
    for (const raw of ['{oops', '', '[]', '"text"']) {
      assert.equal((await call(env, path, { raw })).status, 400, `${path} ${raw}`);
    }
  }
  assert.equal(sent.length, 0);
});

test('no session or a made-up token: no user, no aliases', async () => {
  const { env } = makeEnv();
  for (const token of [undefined, 'made-up']) {
    assert.deepEqual(await (await call(env, '/auth/session', { method: 'GET', token })).json(), { user: null });
    assert.equal((await call(env, '/auth/me-aliases', { method: 'GET', token })).status, 401);
  }
});

test('unknown paths and wrong methods are 404', async () => {
  const { env } = makeEnv();
  assert.equal((await call(env, '/', { method: 'GET' })).status, 404);
  assert.equal((await call(env, '/auth/nope', { method: 'GET' })).status, 404);
  assert.equal((await call(env, '/auth/request-link', { method: 'GET' })).status, 404);
});

test('normalizeAlias: url-safe names of 2 to 31 characters only', () => {
  assert.equal(normalizeAlias(' My Page '), 'mypage');
  assert.equal(normalizeAlias('a-b_9'), 'a-b_9');
  assert.equal(normalizeAlias('a'.repeat(31)), 'a'.repeat(31));
  for (const bad of ['', 'a', 'a'.repeat(32), '-ab', 'a/b', '../x', 'a?b', '陳大文', null]) {
    assert.equal(normalizeAlias(bad), null, String(bad));
  }
});
