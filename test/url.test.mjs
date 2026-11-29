// Failing-if-broken unit tests for src/libs/url.js — the URL contract:
// rooms and private pages live in the path, view state in the query,
// questions in the hash, and reserved names can never be rooms.
// Run: npm run test:url
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildViewQuery, isReservedSegment, isSafeNextPath, nameToSegment,
  parseLocation, parsePath, parseQuestionHash, parseViewQuery, presentUrl,
  questionUrl, roomPath, roomUrl, aliasPath,
} from "../src/libs/url.js";

test("nameToSegment strips all whitespace (historical behaviour)", () => {
  assert.equal(nameToSegment("town hall"), "townhall");
  assert.equal(nameToSegment("  my  room "), "myroom");
  assert.equal(nameToSegment(""), "");
  assert.equal(nameToSegment(null), "");
});

test("reserved segments: real routes, function ns, prefix, public files", () => {
  for (const n of ["settings", "Settings", "AUTH", "api", "u", "404", "index",
    "favicon.ico", "og.png", "robots.txt", "sitemap.xml", "site.webmanifest"]) {
    assert.equal(isReservedSegment(n), true, n);
  }
  for (const n of ["town-hall", "u2", "settings2", "my-room"]) {
    assert.equal(isReservedSegment(n), false, n);
  }
});

test("parsePath: home, room, private page, real routes", () => {
  assert.deepEqual(parsePath("/"), { thread: "", alias: "" });
  assert.deepEqual(parsePath(""), { thread: "", alias: "" });
  assert.deepEqual(parsePath("/town-hall"), { thread: "town-hall", alias: "" });
  assert.deepEqual(parsePath("/town-hall?present=1"), { thread: "town-hall", alias: "" });
  assert.deepEqual(parsePath("/town-hall#q-123-abc"), { thread: "town-hall", alias: "" });
  assert.deepEqual(parsePath("/u/hector"), { thread: "", alias: "hector" });
  assert.deepEqual(parsePath("/u/hector?sort=newest"), { thread: "", alias: "hector" });
  assert.deepEqual(parsePath("/u"), { thread: "", alias: "" });
  assert.deepEqual(parsePath("/settings"), { thread: "", alias: "" });
  assert.deepEqual(parsePath("/auth/magic?token=x"), { thread: "", alias: "" });
  assert.deepEqual(parsePath("/api/verify-tip"), { thread: "", alias: "" });
  assert.deepEqual(parsePath("/og.png"), { thread: "", alias: "" });
  assert.deepEqual(parsePath("/some/deep/path"), { thread: "", alias: "" });
});

test("path builders round-trip through parsePath", () => {
  assert.equal(roomPath("town hall"), "/townhall");
  assert.equal(aliasPath("hector"), "/u/hector");
  assert.deepEqual(parsePath(roomPath("town-hall")), { thread: "town-hall", alias: "" });
  assert.deepEqual(parsePath(aliasPath("hector")), { thread: "", alias: "hector" });
  assert.equal(roomUrl("https://openq.example", "town-hall"), "https://openq.example/town-hall");
  assert.equal(presentUrl("https://openq.example", "town-hall"), "https://openq.example/town-hall?present=1");
});

test("question deep links: build + parse", () => {
  assert.equal(
    questionUrl("https://o", { thread: "town-hall", key: "1700-ab12" }),
    "https://o/town-hall#q-1700-ab12");
  assert.equal(
    questionUrl("https://o", { alias: "hector", key: "1700-ab12" }),
    "https://o/u/hector#q-1700-ab12");
  assert.equal(
    questionUrl("https://o", { key: "1700-ab12" }),
    "https://o/#q-1700-ab12");
  assert.equal(parseQuestionHash("#q-1700-ab12"), "1700-ab12");
  assert.equal(parseQuestionHash("#other"), null);
  assert.equal(parseQuestionHash(""), null);
  assert.equal(parseQuestionHash(null), null);
});

test("view query: defaults omitted, values round-trip, junk falls back", () => {
  assert.equal(buildViewQuery({ sort: "top", filter: "open", present: false, q: "" }), "");
  assert.equal(buildViewQuery({ sort: "newest", filter: "answered", present: false }),
    "sort=newest&filter=answered");
  assert.equal(buildViewQuery({ sort: "top", filter: "open", present: true }), "present=1");
  assert.deepEqual(parseViewQuery("/room?sort=newest&filter=answered"),
    { sort: "newest", filter: "answered", present: false, q: "" });
  assert.deepEqual(parseViewQuery("/room?present=1"),
    { sort: "top", filter: "open", present: true, q: "" });
  assert.deepEqual(parseViewQuery("/room?sort=bogus&filter=nope#q-1"),
    { sort: "top", filter: "open", present: false, q: "" });
  assert.deepEqual(parseViewQuery("/room"),
    { sort: "top", filter: "open", present: false, q: "" });
});

test("view query: search text rides in ?q= (URL = STATE)", () => {
  assert.equal(buildViewQuery({ sort: "top", filter: "open", q: "hello world" }), "q=hello+world");
  assert.deepEqual(parseViewQuery("/room?q=hello+world"),
    { sort: "top", filter: "open", present: false, q: "hello world" });
  assert.deepEqual(parseViewQuery("/room?sort=newest&q=x&filter=all"),
    { sort: "newest", filter: "all", present: false, q: "x" });
  // round-trip
  const qs = buildViewQuery({ sort: "newest", filter: "all", present: true, q: "café?" });
  assert.deepEqual(parseViewQuery(`/r?${qs}`),
    { sort: "newest", filter: "all", present: true, q: "café?" });
});

test("parseLocation: the single URL → state derivation, defaults inferred", () => {
  // Bare home URL: every state inferred from absence.
  assert.deepEqual(parseLocation("/"), {
    thread: "", alias: "", sort: "top", filter: "open",
    present: false, q: "", questionKey: null,
  });
  // Fully specified room URL: everything decided by the URL.
  assert.deepEqual(parseLocation("/town-hall?sort=newest&filter=answered&q=visa&present=1#q-1700-ab12"), {
    thread: "town-hall", alias: "", sort: "newest", filter: "answered",
    present: true, q: "visa", questionKey: "1700-ab12",
  });
  // Private page + deep link.
  assert.deepEqual(parseLocation("/u/hector#q-1700-zz"), {
    thread: "", alias: "hector", sort: "top", filter: "open",
    present: false, q: "", questionKey: "1700-zz",
  });
  // Real route: no room, defaults.
  assert.deepEqual(parseLocation("/settings"), {
    thread: "", alias: "", sort: "top", filter: "open",
    present: false, q: "", questionKey: null,
  });
});

test("isSafeNextPath: same-origin absolute paths only", () => {
  for (const ok of ["/", "/town-hall", "/u/hector", "/town-hall?present=1", "/room#q-1-abc"]) {
    assert.equal(isSafeNextPath(ok), true, ok);
  }
  for (const bad of ["", null, undefined, 42, "https://evil.example/x",
    "//evil.example/x", "/\\evil", "/auth/magic", "/auth/magic?token=x",
    "town-hall", "/has space", "/x".repeat(300)]) {
    assert.equal(isSafeNextPath(bad), false, String(bad));
  }
});
