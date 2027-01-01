// Failing-if-broken: what the app writes to the graph is read back, nested
// nodes and rows stored earlier included. Runs the real Gun with no peers and
// an in-memory localStorage, so nothing reaches a relay.
// Run: node --test test/live-tree.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { loadAppModules, memoryStorage } from "./app-loader.mjs";

// Gun attaches its storage only in a browser; without it nested writes never land.
globalThis.window = globalThis;
globalThis.location = {};
Object.defineProperty(globalThis, "localStorage", { value: memoryStorage(), configurable: true });
const { default: Gun } = await import("gun/gun.js");
const gun = globalThis.testGun = Gun({ peers: [], axe: false, multicast: false, lack: 500 }); // lack: how long an unanswered write keeps node alive

loadAppModules({ "./gun": "data:text/javascript,export default globalThis.testGun" });
const g = await import("../src/libs/hooks.js");
const { liveTree } = await import("../src/libs/liveTree.js");

const me = g.getVoterId();

// The latest tree of a subscription, and a wait until it looks right.
const watch = (subscribe) => {
  const seen = { tree: undefined };
  seen.stop = subscribe((tree) => { seen.tree = tree; });
  seen.becomes = async (want) => {
    for (let i = 0; i < 100; i++) {
      try { assert.deepEqual(seen.tree, want); return; } catch { await new Promise((r) => setTimeout(r, 20)); }
    }
    assert.deepEqual(seen.tree, want);
  };
  return seen;
};
const settle = () => new Promise((r) => setTimeout(r, 200));

test("votes and status written by full path show, stored before or after the page opened", async () => {
  gun.get("t/votes").put({ q1: "old question" });
  gun.get("t/votes/v/q1").put({ v1: 1 });
  gun.get("t/votes/st/q1").put({ answered: true });
  await settle();
  const votes = watch((cb) => g.liveQuestionNodes("votes", "v", cb));
  const status = watch((cb) => g.liveQuestionNodes("votes", "st", cb));
  await votes.becomes({ q1: { v1: 1 } });
  await status.becomes({ q1: { answered: true } });

  gun.get("t/votes").put({ q2: "new question" });
  gun.get("t/votes/v/q2").put({ v1: 1 });
  gun.get("t/votes/v/q1").get("v1").put(null);
  gun.get("t/votes/st/q2").put({ flags: { v1: 1 } });
  g.mergeInto("votes", "q1", "q2");
  await votes.becomes({ q1: { v1: null }, q2: { v1: 1 } });
  await status.becomes({ q1: { answered: true, mergedInto: "q2" }, q2: { flags: { v1: 1 } } });

  gun.get("t/votes").get("q2").put(null); // the host deletes a question
  await votes.becomes({ q1: { v1: null }, q2: null });
  votes.stop(); status.stop();
});

test("replies, polls with options and votes, and mutes show their nested values", async () => {
  const replies = watch((cb) => liveTree("t/nest/r", cb));
  const polls = watch((cb) => liveTree("t/nest/polls", cb));
  const meta = watch((cb) => liveTree("t/nest/meta", cb));
  g.addReply("nest", "q1", "r1", "hi", "v1");
  await replies.becomes({ q1: { r1: { text: "hi", by: "v1" } } });
  g.deleteReply("nest", "q1", "r1");
  await replies.becomes({ q1: { r1: null } });

  g.createPoll("nest", "p1", { q: "Q", options: ["a", "b"] });
  await settle();
  g.votePoll("nest", "p1", 1);
  const { createdAt } = polls.tree.p1;
  await polls.becomes({ p1: { q: "Q", options: { 0: "a", 1: "b" }, by: null, createdAt, closed: false, votes: { [me]: 1 } } });
  g.deletePoll("nest", "p1");
  await polls.becomes({ p1: null });

  g.setMutedAuthor("nest", "v1", true);
  await meta.becomes({ mutedAuthors: { v1: 1 } });
  replies.stop(); polls.stop(); meta.stop();
});

test("a stopped reader hears nothing more and leaves the other readers alone", async () => {
  const gone = watch((cb) => liveTree("t/two/r", cb));
  const stays = watch((cb) => liveTree("t/two/r", cb));
  g.addReply("two", "q1", "r1", "one", "v1");
  await gone.becomes({ q1: { r1: { text: "one", by: "v1" } } });
  await stays.becomes(gone.tree);
  gone.stop();
  g.addReply("two", "q1", "r2", "two", "v1");
  await stays.becomes({ q1: { r1: { text: "one", by: "v1" }, r2: { text: "two", by: "v1" } } });
  assert.deepEqual(Object.keys(gone.tree.q1), ["r1"]);
  stays.stop();
});

test("a link cycle in the graph ends at the depth bound", async () => {
  gun.get("loop").put({ name: "x" });
  await settle();
  gun.get("loop").get("self").put(gun.get("loop"));
  const loop = watch((cb) => liveTree("loop", cb));
  await loop.becomes({ name: "x", self: { name: "x", self: { name: "x" } } });
  loop.stop();
});
