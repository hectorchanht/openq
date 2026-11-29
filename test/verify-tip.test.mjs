// Failing-if-broken tests for the Cloudflare Pages Function port of
// /api/verify-tip (functions/api/verify-tip.js). Run: npm run test:verify-tip
import assert from "node:assert/strict";
import test from "node:test";
import { handleVerifyTip } from "../functions/api/verify-tip.js";

const req = (body, method = "POST") =>
  new Request("https://openq.example/api/verify-tip", {
    method,
    headers: { "Content-Type": "application/json" },
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });

const gumroad = (payload, ok = true) => async () => ({
  ok,
  json: async () => payload,
});

test("non-POST is 405 fail-closed", async () => {
  const res = await handleVerifyTip(req(null, "GET"), gumroad({ success: true }));
  assert.equal(res.status, 405);
  assert.deepEqual(await res.json(), { ok: false });
});

test("empty / missing / overlong keys fail closed without calling Gumroad", async () => {
  let calls = 0;
  const counting = async () => { calls++; return { ok: true, json: async () => ({ success: true }) }; };
  for (const body of [{}, { licenseKey: "" }, { licenseKey: "   " }, { licenseKey: "x".repeat(201) }, { licenseKey: 42 }]) {
    const res = await handleVerifyTip(req(body), counting);
    assert.deepEqual(await res.json(), { ok: false });
  }
  assert.equal(calls, 0);
});

test("bogus key: Gumroad success=false -> ok:false", async () => {
  const res = await handleVerifyTip(req({ licenseKey: "bogus" }), gumroad({ success: false }));
  assert.deepEqual(await res.json(), { ok: false });
});

test("bogus key: Gumroad non-200 -> ok:false", async () => {
  const res = await handleVerifyTip(req({ licenseKey: "bogus" }), gumroad({}, false));
  assert.deepEqual(await res.json(), { ok: false });
});

test("valid Gumroad key -> ok:true (and refunded/chargedback -> ok:false)", async () => {
  const okRes = await handleVerifyTip(req({ licenseKey: "REAL-KEY" }), gumroad({ success: true }));
  assert.deepEqual(await okRes.json(), { ok: true });
  for (const extra of [{ refunded: true }, { chargedback: true }]) {
    const res = await handleVerifyTip(req({ licenseKey: "REAL-KEY" }), gumroad({ success: true, ...extra }));
    assert.deepEqual(await res.json(), { ok: false });
  }
});

test("network exception fails closed", async () => {
  const res = await handleVerifyTip(req({ licenseKey: "ANY" }), async () => { throw new Error("down"); });
  assert.deepEqual(await res.json(), { ok: false });
});

test("malformed JSON body fails closed", async () => {
  const bad = new Request("https://openq.example/api/verify-tip", { method: "POST", body: "not-json" });
  const res = await handleVerifyTip(bad, gumroad({ success: true }));
  assert.deepEqual(await res.json(), { ok: false });
});
