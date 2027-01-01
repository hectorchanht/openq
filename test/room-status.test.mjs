// Failing-if-broken: a room URL answers 200 with the app shell; a missing
// asset still answers 404.
// Run: npm run test:room-status
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { onRequest } from "../functions/_middleware.js";

const SHELL = "<html>app shell</html>";
const ask = (path, { method = "GET", status = 404 } = {}) => onRequest({
  request: new Request(`https://openq.test${path}`, { method }),
  next: async () => new Response(SHELL, { status, headers: { "cache-control": "no-store", "content-type": "text/html" } }),
});

test("rooms and private pages answer 200 with the app shell", async () => {
  for (const p of ["/opent1", "/opent1/", "/opent1?present=1", "/town-hall", "/v1.2",
    "/%E5%95%8F%E7%AD%94", "/u/hector"]) {
    const res = await ask(p);
    assert.equal(res.status, 200, p);
    assert.equal(await res.text(), SHELL, p);
    assert.equal(res.headers.get("cache-control"), "no-store", p);
  }
  assert.equal((await ask("/opent1", { method: "HEAD" })).status, 200);
});

test("missing assets and paths that are no room stay 404", async () => {
  for (const p of ["/missing.png", "/app.js", "/.env", "/wp-login.php", "/%2Eenv", "/_next/static/gone.js",
    "/u", "/u/gone.png", "/api", "/api/gone", "/some/deep/path", "/__dawn-surface-probe-404/none"]) {
    assert.equal((await ask(p)).status, 404, p);
  }
  assert.equal((await ask("/opent1", { method: "POST" })).status, 404);
});

test("any answer but 404 passes through unchanged", async () => {
  for (const status of [200, 301, 500]) assert.equal((await ask("/opent1", { status })).status, status);
});

test("_routes.json sends rooms to the Function and keeps build files off it", () => {
  const { include, exclude } = JSON.parse(readFileSync(new URL("../public/_routes.json", import.meta.url)));
  const hit = (rules, p) => rules.some((r) =>
    new RegExp(`^${r.replace(/[.]/g, "\\.").replace(/\*/g, ".*")}$`).test(p));
  const runs = (p) => hit(include, p) && !hit(exclude, p);
  for (const p of ["/opent1", "/u/hector", "/api/verify-tip"]) assert.equal(runs(p), true, p);
  for (const p of ["/_next/static/chunks/main.js", "/og.png"]) assert.equal(runs(p), false, p);
});

test("the deploy asks the live site for a room, a missing asset and an unknown path", () => {
  const yml = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
  const gate = yml.split("\n").find((l) => l.includes("live-check.mjs") && l.includes("exit 0"));
  for (const c of ["/opent1 200", "/missing-asset.png 404", "/__dawn-surface-probe-404/none 404"]) {
    assert.ok(gate.includes(`&& answers ${c} &&`), c);
  }
  assert.match(yml, /for o in "\$ORIGIN" "\$ORIGIN_OLD"/);
});
