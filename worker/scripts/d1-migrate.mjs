// D1 migration step of deploy-worker.yml: the schema reaches production before
// the code (expand / contract, Sadalage & Fowler). Any error exits 1 and the
// worker is not deployed.
//
//   node scripts/d1-migrate.mjs           rehearse, then migrate production
//   node scripts/d1-migrate.mjs --check   read only; exit 1 if anything is pending
//
// 1. Pending = migrations/*.sql minus production's d1_migrations table (kept by
//    `wrangler d1 migrations`).
// 2. Rehearse: rebuild production's CURRENT schema (no rows) in node:sqlite,
//    apply the pending files there, compare with what this commit expects. A
//    column somebody added by hand fails here, before production is touched.
// 3. Record the Time Travel bookmark (restore point), apply, read back.
//
// A token without D1 access (Cloudflare code 7403) skips all this with a
// warning: the worker adds the same columns through its own binding
// (src/schema.js), and the lane's live check requires /health to confirm them.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = 'openq-accounts';
const SCHEMA_SQL = 'SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL';
const ORDER = ['table', 'index', 'view', 'trigger'];
const internal = (name) => /^(sqlite_|_cf_|d1_migrations$)/.test(name);

function columnsOf(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  return new Set(tables.filter((t) => !internal(t.name)).flatMap(({ name }) =>
    db.prepare(`PRAGMA table_info("${name}")`).all().map((c) => `${name}.${c.name}`)));
}

function build(statements) {
  const db = new DatabaseSync(':memory:');
  try {
    for (const sql of statements) db.exec(sql);
    return columnsOf(db);
  } finally { db.close(); }
}

const schemaStatements = (rows) => rows.filter((o) => !internal(o.name))
  .sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type)).map((o) => o.sql);

// d1: { query(sql) -> rows, apply(), bookmark() }
export async function migrate(d1, { check = false, root = ROOT, log = console.log } = {}) {
  const read = (...p) => readFileSync(path.join(root, ...p), 'utf8');
  const files = readdirSync(path.join(root, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  const live = await d1.query(SCHEMA_SQL);
  const applied = live.some((o) => o.name === 'd1_migrations')
    ? (await d1.query('SELECT name FROM d1_migrations ORDER BY id')).map((r) => r.name) : [];
  const pending = files.filter((f) => !applied.includes(f));
  log(`production: ${applied.length} applied, ${pending.length} pending${pending.length ? `: ${pending.join(', ')}` : ''}`);

  const want = build([read('schema.sql'), ...files.map((f) => read('migrations', f))]);
  const assertComplete = (have, where) => {
    const missing = [...want].filter((c) => !have.has(c));
    if (missing.length) throw new Error(`${where} lacks: ${missing.join(', ')}`);
  };
  assertComplete(build([...schemaStatements(live), ...pending.map((f) => read('migrations', f))]), 'rehearsal');
  log('rehearsal on the live schema: ok');

  if (check) {
    if (pending.length) throw new Error('production D1 is behind this commit');
    return { pending };
  }
  if (!pending.length) return { pending };

  const bookmark = await d1.bookmark();
  if (!bookmark) throw new Error('no Time Travel bookmark: not migrating without a restore point');
  log(`restore point: npx wrangler d1 time-travel restore ${DB} --bookmark=${bookmark}`);
  await d1.apply();
  assertComplete(build(schemaStatements(await d1.query(SCHEMA_SQL))), 'production after migrating');
  log(`production: every column present, users.deleted_at and alias_claims.deleted_at included`);
  return { pending, bookmark };
}

export const noD1Access = (e) => /code: 7403\b/.test(e.message);

function wrangler(...args) {
  try {
    return execFileSync('npx', ['wrangler', 'd1', ...args], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
    });
  } catch (e) {
    throw new Error(`wrangler d1 ${args.slice(0, 2).join(' ')} failed (exit ${e.status}): ${e.stdout || ''}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const flag = process.argv[2];
  if (flag && flag !== '--check') { console.error(`unknown option ${flag}`); process.exit(2); }
  // ::notice / ::error are annotations: readable on a public repo without a token.
  const log = (line) => console.log(process.env.GITHUB_ACTIONS ? `::notice title=d1::${line}` : line);
  migrate({
    query: (sql) => JSON.parse(wrangler('execute', DB, '--remote', '--json', '--command', sql))[0].results,
    apply: () => console.log(wrangler('migrations', 'apply', DB, '--remote')),
    bookmark: () => JSON.parse(wrangler('time-travel', 'info', DB, '--json')).bookmark,
  }, { check: flag === '--check', log }).catch((e) => {
    if (noD1Access(e)) {
      console.log('::warning title=d1::the token has no D1 access: not checked here, the worker adds missing columns itself and /health reports them');
      return;
    }
    console.error(`::error title=d1::${String(e.message).replaceAll('\n', ' ')}`);
    process.exit(1);
  });
}
