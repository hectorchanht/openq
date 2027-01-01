// A live database from before the migrations: the worker has to bring it up to
// date itself, and a closed account must lose its session there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../src/index.js';
import { COLUMNS } from '../src/schema.js';
import { makeTestDb } from './d1shim.mjs';

const MIGRATIONS = new URL('../migrations/', import.meta.url);
const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();

function oldDb() {
  const db = makeTestDb();
  db._raw.exec('ALTER TABLE users DROP COLUMN deleted_at; ALTER TABLE alias_claims DROP COLUMN deleted_at');
  db._raw.exec("INSERT INTO users (id, email) VALUES ('u1', 'old@example.com')");
  return db;
}
const call = (env, path, { body, token } = {}) => worker.fetch(new Request(`https://auth.openq.test${path}`, {
  method: body ? 'POST' : 'GET',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: body && JSON.stringify(body),
}), env);
const columns = (db, table) => db._raw.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

test('the column list is exactly what migrations/ adds', () => {
  assert.deepEqual(COLUMNS.map((c) => c.file), files);
  for (const c of COLUMNS) {
    const sql = readFileSync(new URL(c.file, MIGRATIONS), 'utf8').replace(/^--.*$/gm, '').trim();
    assert.equal(sql, `ALTER TABLE ${c.table} ADD COLUMN ${c.column} ${c.type};`);
  }
});

test('/health adds the missing columns, keeps the rows and records the migrations as wrangler does', async () => {
  const db = oldDb();
  const both = await Promise.all([call({ ACCOUNTS_DB: db }, '/health'), call({ ACCOUNTS_DB: db }, '/health')]);
  for (const res of [...both, await call({ ACCOUNTS_DB: db }, '/health')]) {
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).columns, { 'alias_claims.deleted_at': true, 'users.deleted_at': true });
  }
  assert.ok(columns(db, 'users').includes('deleted_at') && columns(db, 'alias_claims').includes('deleted_at'));
  assert.deepEqual({ ...db._raw.prepare('SELECT * FROM users').get() }, { id: 'u1', email: 'old@example.com', deleted_at: null });
  assert.deepEqual(db._raw.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map((r) => r.name), files);
});

test('/health is 503 when a column cannot be added, so the deploy rolls back', async () => {
  const db = oldDb();
  const prepare = db.prepare;
  db.prepare = (sql) => { if (sql.startsWith('ALTER')) return { bind: () => ({ run: async () => { throw new Error('not authorized'); } }) }; return prepare(sql); };
  const res = await call({ ACCOUNTS_DB: db }, '/health');
  assert.equal(res.status, 503);
  const data = await res.json();
  assert.equal(data.ok, false);
  assert.equal(data.columns['users.deleted_at'], false);
});

test('old database, no /health call first: page names work and a deleted user has no session', async () => {
  const sent = [];
  const db = oldDb();
  const env = { ACCOUNTS_DB: db, RESEND_API_KEY: 're_test_dummy', MAILER: async (m) => { sent.push(m); return true; } };
  assert.equal((await (await call(env, '/auth/alias?alias=someone')).json()).claimed, false);

  const email = 'a@example.com';
  await call(env, '/auth/request-link', { body: { email } });
  const code = /(?:^|\D)(\d{6})(?:\D|$)/m.exec(sent[0].text)[1];
  const { token, user } = await (await call(env, '/auth/verify-code', { body: { email, code } })).json();
  const session = async () => (await (await call(env, '/auth/session', { token })).json()).user;
  assert.equal((await session()).id, user.id);
  db._raw.prepare('UPDATE users SET deleted_at = ? WHERE id = ?').run(Date.now(), user.id);
  assert.equal(await session(), null);
});
