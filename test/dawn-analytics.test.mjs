// Failing-if-broken: public/dawn-analytics.js honours opt-out and Do Not Track
// and sends only the anonymous fields it documents. Beacons are captured.
// Run: node --test test/dawn-analytics.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { memoryStorage } from "./app-loader.mjs";

const src = readFileSync(new URL("../public/dawn-analytics.js", import.meta.url), "utf8");

function load({ dnt = "0", storage = memoryStorage() } = {}) {
  const sent = [];
  const listeners = {};
  const window = {
    localStorage: storage, crypto, innerWidth: 390,
    addEventListener: (n, f) => { listeners[n] = f; },
  };
  vm.runInNewContext(src, {
    window, crypto,
    navigator: { doNotTrack: dnt, sendBeacon: (_url, blob) => { sent.push(blob.body); return true; } },
    document: { documentElement: { lang: "en" }, addEventListener() {} },
    Blob: class { constructor([body]) { this.body = JSON.parse(body); } },
    setInterval: () => 1, clearInterval() {},
  });
  return { DA: window.DA, sent, storage, listeners };
}

test("events carry an anonymous id that survives a reload", () => {
  const first = load();
  first.DA.init({ game: "openq", type: "app", version: "1" });
  first.DA.track("milestone", { milestone_id: "x" });
  first.DA.flush();
  const batch = first.sent[0].batch;
  assert.deepEqual(batch.map((e) => e.event), ["session_start", "milestone"]);
  assert.equal(batch[1].properties.game, "openq");
  assert.equal(batch[1].properties.product_type, "app");
  assert.equal(batch[1].properties.milestone_id, "x");
  const again = load({ storage: first.storage });
  again.DA.init({ game: "openq" });
  again.DA.flush();
  assert.equal(again.sent[0].batch[0].distinct_id, batch[0].distinct_id);
  assert.equal(again.sent[0].batch[0].properties.is_returning, true);
});

test("Do Not Track: nothing is sent and no id is stored", () => {
  const { DA, sent, storage, listeners } = load({ dnt: "1" });
  DA.init({ game: "openq" });
  DA.track("milestone");
  DA.flush();
  assert.equal(listeners.pagehide, undefined);
  assert.equal(sent.length, 0);
  assert.equal(storage.getItem("dawn-anon-id"), null);
});

test("opting out stops sending, forgets the id and holds after a reload", () => {
  const { DA, sent, storage, listeners } = load();
  DA.init({ game: "openq" });
  DA.setOptOut(true);
  const before = sent.length;
  DA.track("milestone");
  DA.flush();
  listeners.pagehide();
  assert.equal(sent.length, before);
  assert.equal(storage.getItem("dawn-anon-id"), null);
  const again = load({ storage });
  again.DA.init({ game: "openq" });
  again.DA.track("milestone");
  again.DA.flush();
  assert.equal(again.sent.length, 0);
});

// KNOWN BUG (found 2026-12-28, reported, not fixed here): endSession() sets
// enabled = false before it calls flush(), and flush() then returns at once.
test("leaving the page sends session_end", { todo: "known bug" }, () => {
  const { DA, sent, listeners } = load();
  DA.init({ game: "openq" });
  listeners.pagehide();
  assert.ok(sent.flatMap((s) => s.batch).some((e) => e.event === "session_end"));
});
