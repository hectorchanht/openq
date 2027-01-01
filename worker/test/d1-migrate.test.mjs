// The migration step of deploy-worker.yml, against a SQLite stand-in for the
// live D1 that starts from schema.sql as it was first applied by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { migrate, noD1Access } from '../scripts/d1-migrate.mjs';

const at = (p) => new URL(`../${p}`, import.meta.url);
const files = readdirSync(at('migrations')).filter((f) => f.endsWith('.sql')).sort();
const quiet = { log: () => {} };

function liveDb({ applyBreaks = false, bookmark = 'bm-1' } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(at('schema.sql'), 'utf8'));
  const calls = [];
  return {
    db, calls,
    query: (sql) => db.prepare(sql).all(),
    bookmark: () => { calls.push('bookmark'); return bookmark; },
    apply: () => {
      calls.push('apply');
      if (applyBreaks) return;
      db.exec('CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)');
      const done = db.prepare('SELECT name FROM d1_migrations').all().map((r) => r.name);
      for (const f of files.filter((n) => !done.includes(n))) {
        db.exec(readFileSync(at(`migrations/${f}`), 'utf8'));
        db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(f);
      }
    },
  };
}
const hasColumn = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === 'deleted_at');

test('migrates with a restore point first, keeps the rows, and a second run changes nothing', async () => {
  const d1 = liveDb();
  d1.db.prepare('INSERT INTO users (id, email) VALUES (?, ?)').run('u1', 'a@example.com');
  assert.deepEqual((await migrate(d1, quiet)).pending, files);
  assert.deepEqual(d1.calls, ['bookmark', 'apply']);
  assert.ok(hasColumn(d1.db, 'users') && hasColumn(d1.db, 'alias_claims'));
  assert.equal(d1.db.prepare('SELECT deleted_at FROM users WHERE id = ?').get('u1').deleted_at, null);
  assert.deepEqual((await migrate(d1, quiet)).pending, []);
  assert.equal(d1.calls.length, 2, 'nothing applied twice');
  await migrate(d1, { ...quiet, check: true });
});

test('--check reads only and refuses a database that is behind', async () => {
  const d1 = liveDb();
  await assert.rejects(migrate(d1, { ...quiet, check: true }), /behind/);
  assert.deepEqual(d1.calls, []);
});

test('a column added by hand stops at the rehearsal, production untouched', async () => {
  const d1 = liveDb();
  d1.db.exec('ALTER TABLE users ADD COLUMN deleted_at INTEGER');
  await assert.rejects(migrate(d1, quiet), /duplicate column/);
  assert.deepEqual(d1.calls, []);
});

test('no bookmark: no migration; an apply that did nothing: refused', async () => {
  const noPoint = liveDb({ bookmark: '' });
  await assert.rejects(migrate(noPoint, quiet), /restore point/);
  assert.deepEqual(noPoint.calls, ['bookmark']);
  await assert.rejects(migrate(liveDb({ applyBreaks: true }), quiet), /production after migrating lacks: .*users\.deleted_at/);
});

test('only a token without D1 access defers to the worker; any other failure stops the lane', () => {
  assert.ok(noD1Access(new Error('wrangler d1 execute failed (exit 1): not authorized to access this service [code: 7403]')));
  for (const m of ['duplicate column name: deleted_at', 'Authentication error [code: 10000]', 'production D1 is behind this commit', 'database 7403aaaa failed']) {
    assert.ok(!noD1Access(new Error(m)), m);
  }
});
