// Verify a Gumroad tip-jar license key so the tipper can hide the sponsored
// strip. Cloudflare Pages Function — ported verbatim (same logic, same
// hash constant, same fail-closed semantics) from the former Next.js API
// route src/pages/api/verify-tip.js when OpenQ moved off Vercel onto
// Cloudflare Pages (2026-11-29). The client path is unchanged:
// POST /api/verify-tip { licenseKey } -> { ok: true } (plus admin: true
// when the master key was used), or { ok: false }.
//
// Fail closed on every error path: empty / overlong input, hash mismatch,
// Gumroad success=false, refunded or charged-back purchase, non-200, or
// any network exception. The master key is compared as SHA-256 hex
// (hash-in-code, never plaintext — the repos are public). Never logs the
// input and exposes nothing beyond ok/admin.
const ADMIN_KEY_SHA256 =
  "67d2d8519b0160af28a8d8f6c3cc97d810fda37161d2b10b1359d480c4ecad77";

const PRODUCT_PERMALINK = "openq-tip";
const GUMROAD_VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify";
const MAX_KEY_LEN = 200;

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

export async function handleVerifyTip(request, fetchFn = fetch) {
  if (request.method !== "POST") {
    return json({ ok: false }, 405, { Allow: "POST" });
  }

  let raw;
  try {
    const body = await request.json();
    raw = body && body.licenseKey;
  } catch {
    return json({ ok: false });
  }
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!key || key.length > MAX_KEY_LEN) {
    return json({ ok: false });
  }

  // Admin master key — bypasses Gumroad so Hector can always unlock.
  const digest = await sha256Hex(key);
  if (digest === ADMIN_KEY_SHA256) {
    return json({ ok: true, admin: true });
  }

  // Gumroad license check. /v2/licenses/verify needs no access token —
  // the product permalink + the buyer's key are the credentials.
  try {
    const body = new URLSearchParams({
      product_permalink: PRODUCT_PERMALINK,
      license_key: key,
    });
    const gumroad = await fetchFn(GUMROAD_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(15000),
    });
    if (!gumroad.ok) return json({ ok: false });
    const data = await gumroad.json();
    if (
      data &&
      data.success === true &&
      data.refunded !== true &&
      data.chargedback !== true
    ) {
      return json({ ok: true });
    }
    return json({ ok: false });
  } catch {
    // network / API / parse error — fail closed
    return json({ ok: false });
  }
}

export async function onRequest(context) {
  return handleVerifyTip(context.request);
}

export async function onRequestPost(context) {
  return handleVerifyTip(context.request);
}
