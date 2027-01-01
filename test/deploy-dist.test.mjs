// Failing-if-broken: scripts/build-deploy-dist.mjs rewrites the Pages Function
// into _worker.js by text replacement. If the function's source changes shape,
// the generated worker breaks only in production.
// Run: node --test test/deploy-dist.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

test("the generated worker serves the tip API and hands everything else to the static site", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "openq-dist-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "out"));
  writeFileSync(path.join(dir, "out/index.html"), "home");
  mkdirSync(path.join(dir, "deploy-dist"));
  writeFileSync(path.join(dir, "deploy-dist/stale.js"), "old");
  cpSync(path.join(root, "functions"), path.join(dir, "functions"), { recursive: true });
  cpSync(path.join(root, "src/libs/url.js"), path.join(dir, "src/libs/url.js"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  execFileSync(process.execPath, [path.join(root, "scripts/build-deploy-dist.mjs")], { cwd: dir });

  assert.equal(readFileSync(path.join(dir, "deploy-dist/index.html"), "utf8"), "home");
  assert.throws(() => readFileSync(path.join(dir, "deploy-dist/stale.js")), "a previous build is cleared");

  const { default: worker, ...others } = await import(pathToFileURL(path.join(dir, "deploy-dist/_worker.js")));
  assert.deepEqual(Object.keys(others), []);
  const env = { ASSETS: { fetch: async (r) => new Response(`asset ${new URL(r.url).pathname}`, { status: 404 }) } };
  const get = (p, init) => worker.fetch(new Request(`https://openq.test${p}`, init), env);
  const room = await get("/town-hall");
  assert.equal(room.status, 200);
  assert.equal(await room.text(), "asset /town-hall");
  assert.equal((await get("/missing.png")).status, 404);
  assert.equal((await get("/api/verify-tip")).status, 405);
  const empty = await get("/api/verify-tip", { method: "POST", body: '{"licenseKey":""}' });
  assert.deepEqual(await empty.json(), { ok: false });
});
