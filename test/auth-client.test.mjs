// Failing-if-broken: the browser side of sign-in (src/libs/auth.js). The token
// it keeps is the only credential the app holds. fetch is faked: no network.
// Run: node --test test/auth-client.test.mjs
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { loadAppModules, memoryStorage } from "./app-loader.mjs";

loadAppModules();
const auth = await import("../src/libs/auth.js");

let calls, reply;
beforeEach(() => {
  globalThis.window = { localStorage: memoryStorage(), sessionStorage: memoryStorage() };
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ path: url.replace(auth.AUTH_API, ""), ...init });
    if (reply instanceof Error) throw reply;
    return new Response(reply.raw ?? JSON.stringify(reply.data), { status: reply.status });
  };
});
const answer = (status, data) => { reply = { status, data }; };
const signIn = async () => {
  answer(200, { ok: true, token: "tok", user: { id: "u1" } });
  await auth.verifySignInCode("a@example.com", "123456");
  calls.length = 0;
};

test("a correct code stores the session, and later calls send it as Bearer", async () => {
  answer(200, { ok: true, token: "tok", user: { id: "u1" } });
  assert.deepEqual(await auth.verifySignInCode("a@example.com", "123456"), { ok: true, user: { id: "u1" } });
  assert.deepEqual(JSON.parse(calls[0].body), { email: "a@example.com", code: "123456" });
  assert.equal(calls[0].headers.authorization, undefined);
  assert.equal(auth.getAuthToken(), "tok");
  answer(200, { user: { id: "u1" } });
  assert.deepEqual(await auth.fetchSessionUser(), { id: "u1" });
  assert.equal(calls[1].headers.authorization, "Bearer tok");
});

test("the magic-link token signs in the same way", async () => {
  answer(200, { ok: true, token: "tok2", user: { id: "u1" } });
  assert.equal((await auth.verifySignInToken("link")).ok, true);
  assert.equal(calls[0].path, "/auth/verify");
  assert.equal(auth.getAuthToken(), "tok2");
});

test("a refused sign-in stores nothing", async () => {
  answer(400, { ok: false, err: "invalid" });
  assert.deepEqual(await auth.verifySignInCode("a@example.com", "000000"), { ok: false, err: "invalid" });
  assert.deepEqual(await auth.verifySignInToken("bad"), { ok: false, err: "invalid-token" });
  answer(429, {});
  assert.deepEqual(await auth.verifySignInCode("a@example.com", "000000"), { ok: false, err: "rate-limited" });
  answer(200, { ok: true }); // no token in the answer
  assert.equal((await auth.verifySignInCode("a@example.com", "123456")).ok, false);
  assert.equal(auth.getAuthToken(), null);
});

test("request-link maps each refusal to the message the panel shows", async () => {
  answer(200, { ok: true });
  assert.deepEqual(await auth.requestSignInLink("a@example.com"), { ok: true });
  for (const [status, err] of [[429, "rate-limited"], [503, "not-configured"], [400, "invalid-email"]]) {
    answer(status, {});
    assert.deepEqual(await auth.requestSignInLink("a@example.com"), { ok: false, err });
  }
  reply = { status: 502, raw: "<html>bad gateway</html>" };
  assert.equal((await auth.requestSignInLink("a@example.com")).ok, false, "an HTML error page does not throw");
});

test("session check: signed-out makes no request, a dead token is dropped, an outage keeps it", async () => {
  assert.equal(await auth.fetchSessionUser(), null);
  assert.equal(calls.length, 0);
  await signIn();
  answer(500, {});
  assert.equal(await auth.fetchSessionUser(), null);
  assert.equal(auth.getAuthToken(), "tok", "a server error must not sign the user out");
  answer(200, { user: null });
  assert.equal(await auth.fetchSessionUser(), null);
  assert.equal(auth.getAuthToken(), null);
});

test("sign-out drops the token here and ends the session on the server, even offline", async () => {
  await signIn();
  answer(200, { ok: true });
  await auth.signOut();
  assert.equal(auth.getAuthToken(), null);
  assert.equal(calls[0].path, "/auth/logout");
  assert.equal(calls[0].headers.authorization, "Bearer tok");
  await signIn();
  reply = new TypeError("Failed to fetch");
  await auth.signOut();
  assert.equal(auth.getAuthToken(), null);
});

test("claimAlias and fetchMyAliases report each outcome", async () => {
  answer(200, { ok: true, alias: "mypage" });
  assert.deepEqual(await auth.claimAlias("My Page"), { ok: true, alias: "mypage" });
  for (const [status, err] of [[409, "alias-taken"], [401, "not-signed-in"], [400, "invalid-alias"]]) {
    answer(status, {});
    assert.deepEqual(await auth.claimAlias("x"), { ok: false, err });
  }
  answer(200, { ok: true, aliases: [{ alias: "mypage" }] });
  assert.deepEqual(await auth.fetchMyAliases(), [{ alias: "mypage" }]);
  answer(401, { ok: false });
  assert.deepEqual(await auth.fetchMyAliases(), []);
});

test("return path after sign-in: single use, same-origin only", () => {
  auth.rememberAuthNext("/town-hall?sort=newest");
  assert.equal(auth.takeAuthNext(), "/town-hall?sort=newest");
  assert.equal(auth.takeAuthNext(), null);
  auth.rememberAuthNext("//evil.example");
  assert.equal(auth.takeAuthNext(), null);
  window.sessionStorage.setItem("openq:auth-next", "https://evil.example"); // planted by other code
  assert.equal(auth.takeAuthNext(), null);
});

test("blocked storage never throws", () => {
  globalThis.window = {
    get localStorage() { throw new Error("denied"); },
    get sessionStorage() { throw new Error("denied"); },
  };
  assert.equal(auth.getAuthToken(), null);
  assert.equal(auth.takeAuthNext(), null);
  auth.rememberAuthNext("/x");
  auth.clearAuthNext();
});

// KNOWN BUG (found 2026-12-28, reported, not fixed here): fetch() rejecting is
// not caught by auth.js nor by its callers, so SignInPanel stays on "Sending…"
// for good, and with a stored token the whole panel never appears.
test("offline: a sign-in call answers { ok: false } instead of throwing", { todo: "known bug" }, async () => {
  reply = new TypeError("Failed to fetch");
  assert.equal((await auth.requestSignInLink("a@example.com")).ok, false);
});
