// Failing-if-broken: the relay probe must go red when live sync is down.
// Run: npm run test:relay
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import WebSocket from "ws"; // comes with gun
import { probe, relaysIn } from "../scripts/relay-probe.mjs";

// A site whose bundle names `relays`, plus a relay that forwards only if told to.
// The bundle answers 404 to its first `missing` requests, as right after a deploy.
async function stage(t, { forward = true, relays, missing = 0 } = {}) {
  let js = "";
  const server = http.createServer((req, res) => {
    if (req.url.endsWith(".js")) {
      if (missing-- > 0) res.statusCode = 404;
      return res.end(js);
    }
    res.setHeader("content-type", "text/html");
    res.end('<script src="/_next/app.js" defer=""></script><script src="https://cdn.invalid/x.js"></script>');
  });
  const wss = new WebSocket.Server({ server, path: "/gun" });
  wss.on("connection", (ws) => ws.on("message", (raw) => {
    if (forward) for (const c of wss.clients) if (c !== ws) c.send(String(raw));
  }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { for (const c of wss.clients) c.terminate(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  js = `x=[${(relays || [`${origin}/gun`]).map((r) => JSON.stringify(r)).join()}]`;
  return origin;
}
const DEAD = "http://127.0.0.1:1/gun";
const run = async (site) => {
  const lines = [];
  return { ok: await probe([site], { timeoutMs: 400, tries: 1, settleMs: 300, gapMs: 20, log: (l) => lines.push(l) }), out: lines.join("\n") };
};

test("green when the relay the site ships carries a write to a second client", async (t) => {
  const r = await run(await stage(t));
  assert.equal(r.ok, true, r.out);
});

test("red when no relay answers, naming the site and the relay", async (t) => {
  const site = await stage(t, { relays: [DEAD] });
  const r = await run(site);
  assert.equal(r.ok, false);
  assert.ok(r.out.includes(site) && r.out.includes(DEAD), r.out);
});

test("red when the relay connects but does not sync", async (t) => {
  const r = await run(await stage(t, { forward: false }));
  assert.equal(r.ok, false);
  assert.match(r.out, /no sync within/);
});

test("red when the site ships no relay", async (t) => {
  const r = await run(await stage(t, { relays: [] }));
  assert.equal(r.ok, false);
  assert.match(r.out, /names no relay/);
});

test("green when a file of the site answers 404 only for a short time", async (t) => {
  const r = await run(await stage(t, { missing: 2 }));
  assert.equal(r.ok, true, r.out);
});

test("red when a file of the site stays 404, naming the file", async (t) => {
  const r = await run(await stage(t, { missing: Infinity }));
  assert.equal(r.ok, false);
  assert.match(r.out, /live queues do not sync.*app\.js answered HTTP 404/);
});

test("relaysIn reads each relay once and skips longer paths", () => {
  assert.deepEqual(relaysIn('a="https://r.example/gun",b="https://r.example/gun",c="https://gun.eco/docs",d="https://x.example/gun/lib"'),
    ["https://r.example/gun"]);
});
