#!/usr/bin/env node
// Do live queues sync? Reads the relay URLs out of the JavaScript each site
// serves, then writes through one WebSocket and waits for the value on a
// second one. A page probe cannot see this: the app loads fine with every
// relay dead.
//
//   node scripts/relay-probe.mjs [site origin…]
//
// Exit 0 = every site ships at least one relay that syncs, 1 = red.
import { pathToFileURL } from "node:url";

const SITES = ["https://openq.dawnstudio.app", "https://openq.hectorchan.com"];
// One fixed node outside t/ (rooms) and u/ (pages), overwritten every run.
const SOUL = "openq-relay-probe";

export const relaysIn = (js) => [...new Set(js.match(/https?:\/\/[\w.:-]+\/gun\b(?!\/)/g) || [])];

async function getText(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${url} answered HTTP ${r.status}`);
  return r.text();
}

export async function siteRelays(origin) {
  const html = await getText(origin);
  const srcs = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => new URL(m[1], origin));
  const own = srcs.filter((u) => u.origin === new URL(origin).origin);
  return relaysIn((await Promise.all(own.map(getText))).join("\n"));
}

const open = (url) => new Promise((resolve, reject) => {
  const ws = new WebSocket(url.replace(/^http/, "ws"));
  ws.onopen = () => resolve(ws);
  ws.onerror = () => reject(new Error("WebSocket did not connect"));
});

// Resolves with the round-trip time in ms, rejects when the relay does not sync.
export async function checkRelay(url, timeoutMs = 10_000) {
  const sockets = [];
  let timer, poll;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no sync within ${timeoutMs} ms`)), timeoutMs);
  });
  const sync = async () => {
    const [a, b] = await Promise.all([open(url), open(url)].map((p) => p.then((ws) => (sockets.push(ws), ws))));
    const now = Date.now();
    const token = `${now}-${Math.random().toString(36).slice(2, 10)}`;
    const seen = new Promise((resolve) => {
      b.onmessage = (m) => String(m.data).includes(token) && resolve(Date.now() - now);
    });
    a.send(JSON.stringify({ "#": `p${token.slice(-8)}`, put: { [SOUL]: { _: { "#": SOUL, ">": { at: now } }, at: token } } }));
    let n = 0;
    poll = setInterval(() => b.send(JSON.stringify({ "#": `g${n++}${token.slice(-8)}`, get: { "#": SOUL } })), 1000);
    return seen;
  };
  try {
    return await Promise.race([sync(), deadline]);
  } finally {
    clearTimeout(timer);
    clearInterval(poll);
    for (const ws of sockets) ws.close();
  }
}

// Right after a deploy a site can serve the new page before all of its files
// (404 on openq.hectorchan.com, 2026-12-26). Read page and files again until
// they fit together; a site still unreadable after `settleMs` throws.
async function settledRelays(origin, { settleMs, gapMs, log }) {
  const end = Date.now() + settleMs;
  for (;;) {
    try { return await siteRelays(origin); } catch (e) {
      if (Date.now() + gapMs > end) throw e;
      log(`wait ${origin}: ${e.message}; trying again`);
    }
    await new Promise((r) => setTimeout(r, gapMs));
  }
}

export async function probe(sites, { timeoutMs, tries = 3, settleMs = 120_000, gapMs = 10_000, log = console.log } = {}) {
  const checked = new Map();
  const check = async (relay) => {
    if (!checked.has(relay)) {
      let result;
      for (let i = 0; i < tries && !result?.ok; i++) {
        result = await checkRelay(relay, timeoutMs).then((ms) => ({ ok: true, ms }), (e) => ({ ok: false, why: e.message }));
      }
      checked.set(relay, result);
    }
    return checked.get(relay);
  };
  let ok = true;
  for (const site of sites) {
    let relays = [], why = "its JavaScript names no relay";
    try { relays = await settledRelays(site, { settleMs, gapMs, log }); } catch (e) { why = e.message; }
    let live = 0;
    for (const relay of relays) {
      const r = await check(relay);
      if (r.ok) live++;
      log(`${r.ok ? "ok  " : "dead"} ${site} -> ${relay} ${r.ok ? `synced in ${r.ms} ms` : r.why}`);
    }
    if (live) continue;
    ok = false;
    const msg = `prod ${site}: live queues do not sync, ${relays.length ? `none of ${relays.length} relay(s) answers (${relays.join(", ")})` : why}`;
    log(process.env.GITHUB_ACTIONS ? `::error title=OpenQ relay down::${msg}` : `RED  ${msg}`);
  }
  return ok;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sites = process.argv.slice(2);
  process.exit((await probe(sites.length ? sites : SITES)) ? 0 : 1);
}
