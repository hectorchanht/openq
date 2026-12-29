// Failing-if-broken: what the host and audience actions in src/libs/hooks.js
// write to the graph. A recording stub stands in for gun.js, so nothing
// reaches a relay. It checks the writes only; whether the app then shows them
// is test/room-interactions.py.
// Run: node --test test/graph-writes.test.mjs
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { loadAppModules, memoryStorage } from "./app-loader.mjs";

const stub = `
  export const writes = [];
  const node = (path) => ({
    get: (k) => node(path + " > " + k),
    put: (v) => { writes.push([path, v]); },
  });
  export default { get: node };`;
const url = `data:text/javascript,${encodeURIComponent(stub)}`;
loadAppModules({ "./gun": url });
const { writes } = await import(url);
const g = await import("../src/libs/hooks.js");

beforeEach(() => {
  writes.length = 0;
  globalThis.window = { localStorage: memoryStorage() };
});

test("approve: the question goes live and leaves the queue", () => {
  g.approvePending("room", "k1", "hello");
  assert.deepEqual(writes, [["t/room", { k1: "hello" }], ["t/room/p > k1", null]]);
});

test("reject: the question leaves the queue, loses its author stamp and never goes live", () => {
  g.rejectPending("room", "k1");
  assert.deepEqual(writes, [["t/room/p > k1", null], ["t/room/a > k1", null]]);
});

test("mute and unmute touch one author only", () => {
  g.setMutedAuthor("room", "v1", true);
  g.setMutedAuthor("room", "v1", false);
  assert.deepEqual(writes, [
    ["t/room/meta > mutedAuthors", { v1: 1 }],
    ["t/room/meta > mutedAuthors > v1", null],
  ]);
});

test("reply and delete reply", () => {
  g.addReply("room", "q1", "r1", "hi", "v1");
  g.deleteReply("room", "q1", "r1");
  assert.deepEqual(writes, [
    ["t/room/r > q1", { r1: { text: "hi", by: "v1" } }],
    ["t/room/r > q1 > r1", null],
  ]);
});

test("merge and unmerge; a question never merges into itself", () => {
  g.mergeInto("room", "q1", "q1");
  assert.deepEqual(writes, []);
  g.mergeInto("room", "q1", "q2");
  g.unmerge("room", "q1");
  assert.deepEqual(writes, [
    ["t/room/st > q1", { mergedInto: "q2" }],
    ["t/room/st > q1 > mergedInto", null],
  ]);
});

test("polls: at least 2 options, at most 6; one changeable vote per browser", () => {
  g.createPoll("room", "p1", { q: "Q", options: ["only"] });
  assert.deepEqual(writes, []);
  g.createPoll("room", "p1", { q: "Q", options: [..."abcdefgh"] });
  const { createdAt, ...def } = writes[0][1].p1;
  assert.ok(createdAt > 0);
  assert.deepEqual(def, { q: "Q", options: { 0: "a", 1: "b", 2: "c", 3: "d", 4: "e", 5: "f" }, by: null, closed: false });
  writes.length = 0;
  g.votePoll("room", "p1", 0);
  g.votePoll("room", "p1", 1);
  g.setPollClosed("room", "p1", true);
  const me = g.getVoterId();
  assert.deepEqual(writes, [
    ["t/room/polls > p1 > votes", { [me]: 0 }],
    ["t/room/polls > p1 > votes", { [me]: 1 }],
    ["t/room/polls > p1", { closed: true }],
  ]);
});

test("a missing room or key writes nothing", () => {
  g.approvePending("", "k", "x");
  g.rejectPending("room", "");
  g.setMutedAuthor("room", "", true);
  g.addReply("room", "q1", "r1", "", "v1");
  g.deleteReply("room", "q1", "");
  g.mergeInto("room", "q1", "");
  g.unmerge("room", "");
  g.votePoll("room", "p1", null);
  g.deletePoll("room", "");
  assert.deepEqual(writes, []);
});

test("the voter id persists per browser; countKeys skips gun's own key and retracted votes", () => {
  const id = g.getVoterId();
  assert.match(id, /^v-/);
  assert.equal(g.getVoterId(), id);
  globalThis.window = { localStorage: memoryStorage() };
  assert.notEqual(g.getVoterId(), id);
  assert.equal(g.countKeys({ _: {}, a: 1, b: null, c: 1 }), 2);
  assert.equal(g.countKeys(undefined), 0);
});
