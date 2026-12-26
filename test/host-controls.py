#!/usr/bin/env python3
"""Failing-if-broken: whoever opens a queue is its host AT ONCE, no reload.

Every component runs its own useThreadMeta (src/libs/hooks.js), so a host key
written by one of them must reach all the others. In one page load: open a
queue, post a question, then expect the host's controls on the card and in the
queue header, and expect delete to work.

Against localhost the relay sockets are blocked, so nothing is written to the
production graph. Against a live site it uses the real relay and deletes its
own question.

    npm run build
    python3 test/serve-static.py 8977 out &
    python3 test/host-controls.py http://localhost:8977

Needs `pip install playwright` + `playwright install chromium`.
Exit code 0 = contract holds; 1 = broken (missing controls printed).
"""
import sys
import uuid
from urllib.parse import urlparse

from playwright.sync_api import TimeoutError as PWTimeout
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8977").rstrip("/")
LOCAL = urlparse(BASE).hostname in ("localhost", "127.0.0.1")
ROOM = f"pwhost{uuid.uuid4().hex[:12]}"
QUESTION = "PW host controls question"

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={"width": 390, "height": 844})
    if LOCAL:
        page.route_web_socket("**/*", lambda ws: ws.close())
    loads = []
    page.on("load", lambda: loads.append(page.url))

    page.goto(f"{BASE}/{ROOM}", wait_until="load", timeout=60000)
    page.get_by_role("button", name="Open queue").click(timeout=30000)
    composer = page.get_by_placeholder("Ask a question")
    composer.fill(QUESTION)
    composer.press("Enter")
    card = page.locator('[id^="q-"]').filter(has_text=QUESTION)
    card.wait_for(state="visible", timeout=30000)

    controls = {
        "delete": card.get_by_label("delete post"),
        "pin": card.get_by_label("toggle pin"),
        "answered": card.get_by_label("toggle answered"),
        "queue title (header)": page.get_by_label("edit queue title"),
    }
    missing = []
    for name, control in controls.items():
        try:
            control.wait_for(state="visible", timeout=5000)
        except PWTimeout:
            missing.append(name)
    if missing:
        print(f"FAIL: host controls missing without a reload: {', '.join(missing)}")
        sys.exit(1)

    controls["delete"].click()
    card.wait_for(state="detached", timeout=10000)
    if len(loads) != 1:
        print(f"FAIL: the page loaded {len(loads)} times; this test must not reload")
        sys.exit(1)
    print(f"OK: host has {', '.join(controls)} without a reload; delete works ({BASE}/{ROOM})")
    browser.close()
