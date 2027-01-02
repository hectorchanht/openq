#!/usr/bin/env python3
"""Failing-if-broken contract for URL = STATE in OpenQ (Hector 2026-11-29).

State is DERIVED from the URL (src/libs/url.js parseLocation). Pinned
here, at 390px width, against a running static export:

  a. Queue-name entry navigates: URL becomes /<room>; reload stays in
     the room; Back returns home; Forward re-enters.
  b. Direct-loading /u/<alias> is the private page, NOT a room named
     "u/<alias>" (no queue-creation card, slim header, exact URL).
  c. A reserved name ("settings") is refused inline; URL unchanged.
  d. #q-<postKey> deep link: the 🔗 share button copies the URL; a
     full load of that URL highlights the card and scrolls it into view.
  e. The 🔑 button in BOTH slim bars opens the sign-in modal with the
     email input (quick login from anywhere).
  f. View state: sort/filter/search sync to ?sort=&filter=&q=;
     refresh reproduces the identical view; a FRESH browser context
     opening the shared URL derives the identical view from it.
     Present mode (?present=1) survives refresh too.

Run locally against the static export (serve-static.py mimics Pages'
404.html behaviour — python -m http.server does NOT, and room routing
would be untestable):
    npm run build
    python3 test/serve-static.py 8977 out &
    ~/workspace/venvs/pw/bin/python test/url-nav.py http://localhost:8977

Exit code 0 = contract holds; 1 = broken (failing step printed).
"""
import os
import sys
import time
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://openq.dawnstudio.app").rstrip("/")
ROOM = f"pwroom{int(time.time()) % 100_000_000}"
ALIAS = f"pwpage{int(time.time()) % 100_000_000}"


def fail(msg):
    print(f"FAIL: {msg}")
    sys.exit(1)


def launch_kwargs():
    raw = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if not raw:
        return {}
    u = urlparse(raw)
    proxy = {"server": f"{u.scheme}://{u.hostname}:{u.port}"}
    if u.username:
        proxy["username"] = u.username
    if u.password:
        proxy["password"] = u.password
    bypass = os.environ.get("NO_PROXY") or os.environ.get("no_proxy")
    if bypass:
        proxy["bypass"] = bypass
    return {"proxy": proxy}


def path_of(page):
    return urlparse(page.url).path


with sync_playwright() as pw:
    browser = pw.chromium.launch(**launch_kwargs())
    ctx = browser.new_context(
        viewport={"width": 390, "height": 844},
        permissions=["clipboard-read", "clipboard-write"],
    )
    page = ctx.new_page()
    page.goto(BASE + "/", wait_until="load", timeout=60000)
    page.locator("header").first.wait_for(state="visible", timeout=30000)

    # --- c. Reserved name refused, URL unchanged -------------------------
    queue_input = page.get_by_label("Queue name")
    queue_input.fill("settings")
    queue_input.press("Enter")
    refusal = page.get_by_text("is a reserved name")
    refusal.wait_for(state="visible", timeout=10000)
    if path_of(page) != "/":
        fail(f"reserved name changed the URL: {page.url}")
    print("c. reserved name refused inline, URL unchanged")

    # --- a. Room entry navigates; reload / Back / Forward ----------------
    queue_input.fill(ROOM)
    queue_input.press("Enter")
    page.wait_for_url(f"{BASE}/{ROOM}", timeout=15000)
    page.get_by_text("Start this queue as host?").wait_for(state="visible", timeout=30000)
    print(f"a. entry navigated to /{ROOM}")

    page.reload(wait_until="load")
    page.get_by_text("Start this queue as host?").wait_for(state="visible", timeout=30000)
    print("a. reload stays in the room")

    page.go_back()
    page.wait_for_url(f"{BASE}/", timeout=15000)
    page.get_by_text("A forum in a queue").wait_for(state="visible", timeout=15000)
    page.go_forward()
    page.wait_for_url(f"{BASE}/{ROOM}", timeout=15000)
    page.get_by_text("Start this queue as host?").wait_for(state="visible", timeout=30000)
    print("a. Back exits, Forward re-enters")

    # --- become host so the room controls (sort/filter/search) render ----
    page.get_by_role("button", name="Open queue").click()
    sort_select = page.get_by_label("Sort questions")
    sort_select.wait_for(state="visible", timeout=30000)
    print("room created as host; RoomHeader controls rendered")

    # --- d. Post a question, share it, deep-link it -----------------------
    composer = page.get_by_placeholder("Ask a question")
    composer.fill("PW deep link question")
    composer.press("Enter")
    card = page.locator('[id^="q-"]').first
    card.wait_for(state="visible", timeout=30000)
    card_id = card.get_attribute("id")  # q-<postKey>
    if not card_id or len(card_id) < 5:
        fail(f"question card has no usable id: {card_id!r}")
    page.get_by_label("copy link to this question").first.click()
    page.wait_for_timeout(400)
    try:
        clip = page.evaluate("navigator.clipboard.readText()")
    except Exception:
        clip = ""
    expected_link = f"{BASE}/{ROOM}#{card_id}"
    if clip and clip != expected_link:
        fail(f"share button copied {clip!r}, expected {expected_link!r}")
    print(f"d. question posted ({card_id}); share link {'verified via clipboard' if clip else 'button present (clipboard unreadable here)'}")

    page.goto(expected_link, wait_until="load")
    hl = page.locator(f'[id="{card_id}"][data-highlighted="true"]')
    hl.wait_for(state="visible", timeout=30000)
    page.wait_for_timeout(800)  # retry-scroll interval lands it
    in_view = hl.evaluate(
        "e => { const r = e.getBoundingClientRect(); return r.top >= -8 && r.top < innerHeight; }")
    if not in_view:
        fail("deep-linked question highlighted but not scrolled into view")
    print("d. deep link highlights + scrolls to the question")

    # --- f. View state in the URL; refresh; share to a fresh context ------
    page.goto(f"{BASE}/{ROOM}", wait_until="load")
    sort_select = page.get_by_label("Sort questions")
    sort_select.wait_for(state="visible", timeout=30000)
    sort_select.select_option("newest")
    page.get_by_role("button", name="📋 All").click()
    search_box = page.get_by_placeholder("Search questions")
    search_box.fill("deep")
    page.wait_for_function(
        """() => {
          const u = new URL(location.href);
          return u.searchParams.get('sort') === 'newest'
            && u.searchParams.get('filter') === 'all'
            && u.searchParams.get('q') === 'deep';
        }""", timeout=15000)
    shared_url = page.url
    print(f"f. controls synced to URL: {shared_url}")

    page.reload(wait_until="load")
    sort_select = page.get_by_label("Sort questions")
    sort_select.wait_for(state="visible", timeout=30000)
    if sort_select.input_value() != "newest":
        fail("after refresh, sort select is not 'newest'")
    if page.get_by_role("button", name="📋 All").get_attribute("aria-pressed") != "true":
        fail("after refresh, filter tab 'All' is not active")
    if page.get_by_placeholder("Search questions").input_value() != "deep":
        fail("after refresh, search box lost 'deep'")
    print("f. refresh reproduces the identical view")

    ctx2 = browser.new_context(viewport={"width": 390, "height": 844})
    page2 = ctx2.new_page()
    page2.goto(shared_url, wait_until="load", timeout=60000)
    # The room already exists: the relay hands it to a browser that never saw it.
    sort2 = page2.get_by_label("Sort questions")
    sort2.wait_for(state="visible", timeout=30000)
    page2.get_by_text("PW deep link question").first.wait_for(state="visible", timeout=30000)
    if page2.get_by_text("Start this queue as host?").count():
        fail("fresh context: asked to host a queue that already has one (no relay sync)")
    if sort2.input_value() != "newest":
        fail("fresh context: sort not derived as 'newest' from the shared URL")
    if page2.get_by_role("button", name="📋 All").get_attribute("aria-pressed") != "true":
        fail("fresh context: filter not derived as 'all' from the shared URL")
    if page2.get_by_placeholder("Search questions").input_value() != "deep":
        fail("fresh context: search not derived as 'deep' from the shared URL")
    print("f. fresh context derives the identical view from the shared URL")
    ctx2.close()

    # --- present mode survives refresh ------------------------------------
    page.goto(f"{BASE}/{ROOM}?present=1", wait_until="load")
    page.get_by_text("Waiting for the host to spotlight").wait_for(state="visible", timeout=30000)
    page.reload(wait_until="load")
    page.get_by_text("Waiting for the host to spotlight").wait_for(state="visible", timeout=30000)
    print("f. present mode (?present=1) survives refresh")

    # --- e1. 🔑 in the in-room compact bar opens the sign-in modal ---------
    page.goto(f"{BASE}/{ROOM}", wait_until="load")
    page.get_by_label("Sign in / your account").wait_for(state="visible", timeout=30000)
    page.get_by_label("Sign in / your account").click()
    modal_email = page.get_by_role("dialog").locator('input[type="email"]')
    modal_email.wait_for(state="visible", timeout=15000)
    page.keyboard.press("Escape")
    print("e. 🔑 in-room opens the sign-in modal")

    # --- b. /u/<alias> is a private page, not a room ------------------------
    page.goto(f"{BASE}/u/{ALIAS}", wait_until="load")
    page.wait_for_timeout(2500)  # let any (wrong) room UI settle
    if path_of(page) != f"/u/{ALIAS}":
        fail(f"/u/<alias> URL mangled: {page.url}")
    if page.get_by_text("Start this queue as host?").count() > 0:
        fail("/u/<alias> rendered the queue-creation card — treated as a room")
    if page.get_by_label("Queue name").count() > 0:
        fail("/u/<alias> shows the full landing header — alias not parsed")
    slim_h = page.locator("header").first.bounding_box()["height"]
    if slim_h > 64:
        fail(f"/u/<alias> header not slim ({slim_h:.0f}px) — alias not parsed")
    print(f"b. /u/{ALIAS} is the private page (slim header {slim_h:.0f}px)")

    # --- e2. 🔑 in the landing slim bar, pinned after a scroll up -----------
    page.goto(BASE + "/", wait_until="load")
    page.locator("header").first.wait_for(state="visible", timeout=30000)
    for y in (800, 740):  # the header leaves on the way down; a scroll up pins the slim bar
        page.evaluate("y => window.scrollTo(0, y)", y)
        page.wait_for_timeout(300)
    page.get_by_label("Sign in / your account").wait_for(state="visible", timeout=10000)
    page.get_by_label("Sign in / your account").click()
    page.get_by_role("dialog").locator('input[type="email"]').wait_for(state="visible", timeout=15000)
    print("e. 🔑 in the pinned slim bar opens the sign-in modal")

    ctx.close()
    browser.close()

print(f"PASS: URL = STATE contract holds on {BASE} (room {ROOM})")
