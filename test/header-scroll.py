#!/usr/bin/env python3
"""Failing-if-broken check for the landing header scroll-collapse.

Hector 2026-11-29: the sticky landing header's floating content took
~half a phone screen. Contract pinned here, at 390px width:

  1. At the top: full header is rendered — sign-in email input visible.
  2. Scrolled down 600px: the header has collapsed to the slim one-row
     bar (rendered height <= 64px) and "Your private page" is gone.
  3. Scrolled back to the top: the full header returns.

Run locally against the static export:
    npm run build
    python3 -m http.server 8977 --directory out &   # or any static host
    ~/workspace/venvs/pw/bin/python test/header-scroll.py http://localhost:8977

Or against production:
    ~/workspace/venvs/pw/bin/python test/header-scroll.py https://openq.dawnstudio.app

Exit code 0 = contract holds; 1 = broken (with the failing step printed).
"""
import os
import sys
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "https://openq.dawnstudio.app"
MAX_SLIM_HEIGHT = 64


def fail(msg):
    print(f"FAIL: {msg}")
    sys.exit(1)


def launch_kwargs():
    # Sandboxed environments route egress through a proxy given via env;
    # Chromium does not pick it up on its own. Localhost stays bypassed.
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


with sync_playwright() as pw:
    browser = pw.chromium.launch(**launch_kwargs())
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.goto(BASE, wait_until="load", timeout=60000)

    header = page.locator("header").first
    header.wait_for(state="visible", timeout=30000)

    # 1. Full header at the top, sign-in reachable.
    page.get_by_text("Your private page").wait_for(state="visible", timeout=30000)
    email = page.locator('input[type="email"]').first
    if not email.is_visible():
        fail("sign-in email input not visible at top")
    top_h = header.bounding_box()["height"]
    print(f"top header height: {top_h:.0f}px")
    if top_h <= MAX_SLIM_HEIGHT:
        fail(f"full header unexpectedly slim at top ({top_h:.0f}px)")

    # 1b. The no-migration honesty copy is collapsed by default but one
    # tap away behind "Why email only?".
    if page.get_by_text("Gun keypairs").count() > 0:
        fail("no-migration explanation should start collapsed")
    page.get_by_text("Why email only?").click()
    page.get_by_text("Gun keypairs").wait_for(state="visible", timeout=5000)
    page.get_by_text("Why email only?").click()  # collapse again for step 2
    page.wait_for_timeout(300)

    # 2. Scroll down — header must collapse to the slim bar.
    page.evaluate("window.scrollTo(0, 600)")
    page.wait_for_timeout(700)  # scroll listener (rAF) + 200ms transition
    slim_h = header.bounding_box()["height"]
    print(f"scrolled header height: {slim_h:.0f}px")
    if slim_h > MAX_SLIM_HEIGHT:
        fail(f"header did not collapse: {slim_h:.0f}px > {MAX_SLIM_HEIGHT}px")
    if page.get_by_text("Your private page").count() > 0 and \
            page.get_by_text("Your private page").first.is_visible():
        fail('"Your private page" still visible after scroll-collapse')

    # 3. Back to the top — full header returns.
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(700)
    page.get_by_text("Your private page").wait_for(state="visible", timeout=10000)
    back_h = header.bounding_box()["height"]
    print(f"back-to-top header height: {back_h:.0f}px")
    if back_h <= MAX_SLIM_HEIGHT:
        fail(f"full header did not return at top ({back_h:.0f}px)")

    browser.close()

print(f"PASS: header scroll-collapse contract holds on {BASE} "
      f"(top {top_h:.0f}px -> scrolled {slim_h:.0f}px -> top {back_h:.0f}px)")
