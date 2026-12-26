// Failing-if-broken: which relays the app dials. Queues sync only through
// these, and a build without NEXT_PUBLIC_GUN_PEERS (every GitHub deploy)
// ships the defaults, so a dead default takes live sync down silently.
// Run: npm run test:relay
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_PEERS, resolvePeers } from "../src/libs/peers.js";

// Dawn's Cloudflare account and domain: hosts we can redeploy ourselves.
const DAWN_HOST = /(^|\.)(gowithin\.workers\.dev|dawnstudio\.app)$/;

test("every default relay is https, ends in /gun and is Dawn-owned", () => {
  assert.ok(DEFAULT_PEERS.length > 0);
  for (const p of DEFAULT_PEERS) {
    const u = new URL(p);
    assert.equal(u.protocol, "https:");
    assert.equal(u.pathname, "/gun");
    assert.match(u.hostname, DAWN_HOST, `${u.hostname} is not Dawn-owned`);
  }
});

test("unset or blank env falls back to the defaults", () => {
  for (const env of [undefined, "", " , "]) assert.deepEqual(resolvePeers(env), DEFAULT_PEERS);
});

test("env overrides the defaults", () => {
  assert.deepEqual(resolvePeers(" https://a.example/gun, https://b.example/gun "),
    ["https://a.example/gun", "https://b.example/gun"]);
});

test("gun.js dials resolvePeers and keeps no list of its own", () => {
  const src = readFileSync(new URL("../src/libs/gun.js", import.meta.url), "utf8");
  assert.match(src, /peers: resolvePeers\(process\.env\.NEXT_PUBLIC_GUN_PEERS\)/);
  assert.doesNotMatch(src, /https?:\/\/[^\s'"]+\/gun\b/);
});
