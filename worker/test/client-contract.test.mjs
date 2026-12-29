// Failing-if-broken: the web app's sign-in client (src/libs/auth.js) against
// this worker, joined by a fetch that applies the browser's CORS rules. Each
// side has its own tests with the other one faked; this is the only place a
// renamed route, field, status or header between them turns red.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadAppModules, memoryStorage } from '../../test/app-loader.mjs';
import worker from '../src/index.js';
import { makeTestDb } from './d1shim.mjs';

loadAppModules();
const app = await import('../../src/libs/auth.js');

let env, sent, origin;

async function browserFetch(url, { method, headers, body }) {
  const preflight = await worker.fetch(new Request(url, { method: 'OPTIONS', headers: { origin } }), env);
  const allowed = (name) => (preflight.headers.get(`access-control-allow-${name}`) || '').split(/,\s*/);
  const refused = !allowed('origin').includes(origin)
    || !allowed('methods').includes(method)
    || Object.keys(headers).some((h) => !allowed('headers').includes(h));
  if (refused) throw new TypeError('Failed to fetch');
  const res = await worker.fetch(new Request(url, { method, headers: { ...headers, origin }, body }), env);
  if (res.headers.get('access-control-allow-origin') !== origin) throw new TypeError('Failed to fetch');
  return res;
}

const newDevice = () => {
  globalThis.window = { localStorage: memoryStorage(), sessionStorage: memoryStorage() };
};

beforeEach(() => {
  sent = [];
  env = {
    ACCOUNTS_DB: makeTestDb(),
    RESEND_API_KEY: 're_test_dummy',
    MAILER: async (msg) => { sent.push(msg); return true; },
  };
  origin = 'https://openq.dawnstudio.app';
  globalThis.fetch = browserFetch;
  newDevice();
});

async function emailTo(email) {
  assert.deepEqual(await app.requestSignInLink(email), { ok: true });
  const { text } = sent.at(-1);
  return {
    code: text.match(/(?<!\d)\d{6}(?!\d)/)[0],
    link: new URL(text.match(/https:\/\/\S*token=[^\s"]+/)[0]),
  };
}

async function signIn(email) {
  const { code } = await emailTo(email);
  assert.equal((await app.verifySignInCode(email, code)).ok, true);
}

for (const from of ['https://openq.dawnstudio.app', 'https://openq.hectorchan.com']) {
  test(`${from}: code sign-in, session, sign-out`, async () => {
    origin = from;
    const { code } = await emailTo('a@example.com');
    const r = await app.verifySignInCode('a@example.com', code);
    assert.equal(r.user.email, 'a@example.com');
    assert.equal((await app.fetchSessionUser()).email, 'a@example.com');

    const token = app.getAuthToken();
    await app.signOut();
    assert.equal(app.getAuthToken(), null);
    window.localStorage.setItem('openq:auth-token:v1', token);
    assert.equal(await app.fetchSessionUser(), null, 'the server ended the session too');
    assert.equal(app.getAuthToken(), null, 'the dead token is dropped');
  });
}

test('the emailed link opens a page the app has, and its token signs in once', async () => {
  const { link } = await emailTo('a@example.com');
  assert.ok(existsSync(new URL(`../../src/pages${link.pathname}.js`, import.meta.url)), link.pathname);
  const token = link.searchParams.get('token');
  assert.equal((await app.verifySignInToken(token)).user.email, 'a@example.com');
  assert.equal((await app.fetchSessionUser()).email, 'a@example.com');
  newDevice();
  assert.deepEqual(await app.verifySignInToken(token), { ok: false, err: 'invalid-token' });
  assert.equal(app.getAuthToken(), null);
});

test('page names: claim, list, taken, bad name, signed out', async () => {
  await signIn('a@example.com');
  assert.deepEqual(await app.claimAlias('Town Hall'), { ok: true, alias: 'townhall' });
  assert.deepEqual((await app.fetchMyAliases()).map((a) => a.alias), ['townhall']);
  assert.deepEqual(await app.claimAlias('?'), { ok: false, err: 'invalid-alias' });

  newDevice();
  assert.deepEqual(await app.claimAlias('townhall'), { ok: false, err: 'not-signed-in' });
  assert.deepEqual(await app.fetchMyAliases(), []);
  await signIn('b@example.com');
  assert.deepEqual(await app.claimAlias('townhall'), { ok: false, err: 'alias-taken' });
  assert.deepEqual(await app.fetchMyAliases(), []);
});

test('each refusal reaches the panel as the reason it shows', async () => {
  assert.deepEqual(await app.requestSignInLink('nope'), { ok: false, err: 'invalid-email' });
  const { code } = await emailTo('a@example.com');
  const wrong = code === '000000' ? '000001' : '000000';
  assert.deepEqual(await app.verifySignInCode('a@example.com', wrong), { ok: false, err: 'invalid' });
  await emailTo('a@example.com');
  await emailTo('a@example.com');
  assert.deepEqual(await app.requestSignInLink('a@example.com'), { ok: false, err: 'rate-limited' });
  delete env.RESEND_API_KEY;
  delete env.MAILER;
  assert.deepEqual(await app.requestSignInLink('b@example.com'), { ok: false, err: 'not-configured' });
});
