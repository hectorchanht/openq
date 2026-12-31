#!/usr/bin/env python3
"""Failing-if-broken: what people do in a queue shows up in the queue.

In one browser: open a queue, post a question, then upvote it, reply to it,
launch and vote in a poll, hide the question, and mark it answered. Each
action must be visible afterwards. The unit tests check only what is written
to the graph (test/graph-writes.test.mjs); this checks what is read back.

The relay and every other outside request are blocked, so nothing leaves the
machine. For that reason it runs against localhost only.

    npm run build
    python3 test/serve-static.py 8977 out &
    python3 test/room-interactions.py http://localhost:8977

Needs `pip install playwright` + `playwright install chromium`.
Exit code 0 = contract holds; 1 = broken (each failed action printed).
KNOWN RED since it was written (2026-12-28): not wired into CI until fixed.
"""
import re
import sys
import uuid
from urllib.parse import urlparse

from playwright.sync_api import Error, expect, sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8977").rstrip("/")
if urlparse(BASE).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("localhost only: this test never writes to the live graph")
ROOM = f"pwroom{uuid.uuid4().hex[:12]}"
QUESTION, REPLY, POLL = "PW interactions question", "PW reply text", "PW poll question"
WAIT = 5000

failed = []


def check(name, action):
    try:
        action()
        print(f"ok   {name}")
    except (Error, AssertionError) as e:
        failed.append(name)
        print(f"FAIL {name}: {str(e).strip().splitlines()[0]}")


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    context = browser.new_context(viewport={"width": 1000, "height": 900})
    context.route(lambda url: not url.startswith(BASE), lambda route: route.abort())
    context.route_web_socket("**/*", lambda ws: ws.close())
    page = context.new_page()
    page.set_default_timeout(WAIT)

    page.goto(f"{BASE}/{ROOM}", wait_until="load", timeout=60000)
    page.get_by_role("button", name="Open queue").click(timeout=30000)
    composer = page.get_by_placeholder("Ask a question")
    composer.fill(QUESTION)
    composer.press("Enter")
    card = page.locator('[id^="q-"]').filter(has_text=QUESTION)
    card.wait_for(state="visible", timeout=30000)

    def upvote():
        card.get_by_label("upvote", exact=True).click()
        expect(card.get_by_label(re.compile("^1 upvotes"))).to_be_visible(timeout=WAIT)

    def reply():
        card.get_by_role("button", name="Reply", exact=True).click()
        card.locator("input, textarea").first.fill(REPLY)
        card.get_by_label("send reply").click()
        expect(card.get_by_text(REPLY, exact=True)).to_be_visible(timeout=WAIT)

    def poll():
        page.get_by_role("button", name=re.compile("Host tools")).click()
        page.get_by_role("button", name=re.compile("New poll")).click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_placeholder("Poll question").fill(POLL)
        dialog.get_by_placeholder("Option 1").fill("Red")
        dialog.get_by_placeholder("Option 2").fill("Blue")
        dialog.get_by_role("button", name=re.compile("Launch poll")).click()
        dialog.wait_for(state="detached")
        expect(page.get_by_text(POLL, exact=True)).to_be_visible(timeout=WAIT)
        page.get_by_role("button", name=re.compile("^Blue")).click()
        expect(page.get_by_text(re.compile("You voted .Blue"))).to_be_visible(timeout=WAIT)

    def hide():
        card.get_by_label("toggle hidden").click()
        expect(card.get_by_text(re.compile("hidden", re.I))).to_be_visible(timeout=WAIT)

    def answered():
        card.get_by_label("toggle answered").click()
        # the default view lists open questions only
        expect(card).to_have_count(0, timeout=WAIT)

    check("upvote raises the count", upvote)
    check("reply shows its text", reply)
    check("poll appears and takes a vote", poll)
    check("hidden question is marked for the host", hide)
    check("answered question leaves the open list", answered)
    browser.close()

sys.exit(1 if failed else 0)
