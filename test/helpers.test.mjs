// Failing-if-broken: src/libs/helpers.js, heap.js and sponsored.js — author
// names, duplicate guard, CSV export, private heap, sponsored-strip flags.
// Run: node --test test/helpers.test.mjs
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { loadAppModules, memoryStorage } from "./app-loader.mjs";

loadAppModules();
const h = await import("../src/libs/helpers.js");
const heap = await import("../src/libs/heap.js");
const sp = await import("../src/libs/sponsored.js");

beforeEach(() => {
  globalThis.localStorage = memoryStorage();
  globalThis.window = Object.assign(new EventTarget(), { localStorage: globalThis.localStorage });
});

async function exported(t, rows) {
  let blob, name;
  const a = { click() { name = a.download; } };
  globalThis.document = { createElement: () => a, body: { appendChild() {}, removeChild() {} } };
  t.after(() => { delete globalThis.document; });
  t.mock.method(URL, "createObjectURL", (b) => { blob = b; return "blob:x"; });
  t.mock.method(URL, "revokeObjectURL", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  h.downloadCSV("q.csv", rows);
  return { name, bytes: Buffer.from(await blob.arrayBuffer()).toString("utf8") };
}

test("pseudonym and avatar are stable per author and differ between authors", () => {
  assert.equal(h.pseudonym("v-abc"), h.pseudonym("v-abc"));
  assert.match(h.pseudonym("v-abc"), /^[A-Z][a-z]+ [A-Z][a-z]+-[0-9A-Z]{3}$/);
  assert.deepEqual(h.avatarFor("v-abc"), h.avatarFor("v-abc"));
  assert.equal(new Set(Array.from({ length: 200 }, (_, i) => h.pseudonym(`v-${i}`))).size, 200);
  assert.equal(h.pseudonym(null), "Anonymous");
});

test("duplicate guard finds the closest question and ignores short or unrelated ones", () => {
  const posts = [
    { key: "1", text: "What time does the office open tomorrow?" },
    { key: "2", text: "When will the new office open for visitors?" },
    { key: "3", text: "ok" },
  ];
  assert.equal(h.findSimilarPost("what time does the office open", posts).key, "1");
  assert.equal(h.findSimilarPost("Is lunch provided during training?", posts), null);
  assert.equal(h.findSimilarPost("office open", posts), null);
  assert.equal(h.findSimilarPost("what time does the office open", []), null);
});

test("uniqueKey: ms timestamp first (sort order), no collision in one tick", () => {
  const keys = Array.from({ length: 500 }, h.uniqueKey);
  assert.equal(new Set(keys).size, 500);
  for (const k of keys) assert.match(k, /^\d{13}-[a-z0-9]+$/);
});

test("timeAgo reads ms and legacy seconds; fmtCountdown picks the right unit", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const now = Date.now();
  assert.equal(h.timeAgo(now - 5_000), "just now");
  assert.equal(h.timeAgo(now - 5 * 60_000), "5m ago");
  assert.equal(h.timeAgo((now - 2 * 3_600_000) / 1000), "2h ago");
  assert.equal(h.timeAgo(now - 3 * 86_400_000), "3d ago");
  assert.equal(h.timeAgo("junk"), "just now");
  assert.equal(h.fmtCountdown(0), "expired");
  assert.equal(h.fmtCountdown(59_000), "59s left");
  assert.equal(h.fmtCountdown(61_000), "1m 1s left");
  assert.equal(h.fmtCountdown(3_660_000), "1h 1m left");
  assert.equal(h.fmtCountdown(90_000_000), "1d 1h left");
});

test("CSV export: quotes, commas, newlines and CJK survive; BOM leads for Excel", async (t) => {
  const { name, bytes } = await exported(t, [["question", "votes"], ['say "hi", ok\nline 2', "3"], ["幾點開始？", null]]);
  assert.equal(name, "q.csv");
  assert.equal(bytes, '\uFEFF"question","votes"\n"say ""hi"", ok\nline 2","3"\n"幾點開始？",""');
});

test("heap: round-trips in localStorage; corrupt data reads as empty", () => {
  const item = heap.makeHeapItem("  idea ", "");
  assert.equal(item.text, "idea");
  assert.equal(item.room, "lobby");
  heap.saveHeap([item]);
  assert.deepEqual(heap.loadHeap(), [item]);
  for (const bad of ["{oops", '{"a":1}', "null"]) {
    localStorage.setItem(heap.HEAP_KEY, bad);
    assert.deepEqual(heap.loadHeap(), []);
  }
});

test("sponsored strip: only the hide toggle hides it; being a supporter does not", () => {
  let events = 0;
  window.addEventListener(sp.SPONSORED_HIDE_EVENT, () => { events++; });
  sp.setSupporter();
  assert.equal(sp.isSupporter(), true);
  assert.equal(sp.isSponsoredHidden(), false);
  sp.setSponsoredHidden(true);
  assert.equal(sp.isSponsoredHidden(), true);
  sp.setSponsoredHidden(false);
  assert.equal(sp.isSponsoredHidden(), false);
  assert.equal(events, 2);
});

test("sponsored links: a pill without a url never renders; the rest are https", () => {
  const links = sp.visibleReferralLinks();
  assert.ok(links.length > 0);
  for (const l of [...links, sp.tipJar()]) assert.equal(new URL(l.url).protocol, "https:");
});

// KNOWN BUGS (found 2026-12-28, reported, not fixed here).
test("CSV export: an anonymous question cannot become a spreadsheet formula", { todo: "known bug" }, async (t) => {
  const { bytes } = await exported(t, [['=HYPERLINK("https://evil.example","open")']]);
  assert.doesNotMatch(bytes, /^\uFEFF"[=+\-@]/);
});

test("duplicate guard works for Chinese questions", { todo: "known bug" }, () => {
  const posts = [{ key: "1", text: "請問明天的會議幾點開始？" }];
  assert.equal(h.findSimilarPost("明天的會議幾點開始？", posts)?.key, "1");
});
