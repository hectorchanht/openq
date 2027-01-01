// The worker brings its own D1 up to date. The CI token may not reach D1, this
// worker's binding always does. Additive only: a nullable column each.
// One entry per file in migrations/ (test/schema.test.mjs compares the two).
export const COLUMNS = [
  { file: '0001_alias_claims_deleted_at.sql', table: 'alias_claims', column: 'deleted_at', type: 'INTEGER' },
  { file: '0002_users_deleted_at.sql', table: 'users', column: 'deleted_at', type: 'INTEGER' },
];

const ready = new WeakSet();

// Add the columns this database lacks; returns { 'table.column': exists }.
// Never throws. Once everything is in place it costs nothing more per isolate.
export async function ensureColumns(db) {
  const present = Object.fromEntries(COLUMNS.map((c) => [`${c.table}.${c.column}`, true]));
  if (ready.has(db)) return present;
  for (const { table, column, type } of COLUMNS) {
    const probe = () => db.prepare(`SELECT ${column} FROM ${table} LIMIT 1`).bind().first().then(() => true);
    present[`${table}.${column}`] = await probe()
      .catch(async (e) => {
        if (!/no such column/i.test(String(e))) throw e;
        // Another request may add it first; the second probe decides.
        await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).bind().run().catch(() => {});
        return probe();
      })
      .catch((e) => { console.error(`column ${table}.${column}:`, e); return false; });
  }
  if (!Object.values(present).every(Boolean)) return present;
  try {
    // Wrangler's own bookkeeping, so `wrangler d1 migrations apply` does not
    // add the same columns again and fail.
    await db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)').bind().run();
    for (const { file } of COLUMNS) {
      await db.prepare('INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)').bind(file).run();
    }
    ready.add(db);
  } catch (e) { console.error('d1_migrations:', e); } // the next request tries again
  return present;
}
