#!/usr/bin/env python3
"""Failing-if-broken: whoever opens a queue is its host AT ONCE, no reload.

Every component runs its own useThreadMeta (src/libs/hooks.js), so a host key
written by one of them must reach all the others. In one page load: open a
queue, post a question, then expect the host's controls on the card and in the
queue header, and expect delete to work.

Against localhost it then checks what the audience gets from the host, in two
browsers: a visitor is no host, a question reaches the host, approve and reject
decide what goes live, spotlight and present mode show the question, slow mode and
expiry hold, close stops the audience and reopen lets it back in, and the host
key moves the host to a new browser.

Against localhost the relay is this script passing messages between the pages
(or a blocked socket), so nothing is written to the production graph. Against a
live site it uses the real relay and deletes its own question.

    npm run build
    python3 test/serve-static.py 8977 out &
    python3 test/host-controls.py http://localhost:8977

Needs `pip install playwright` + `playwright install chromium`.
Exit code 0 = contract holds; 1 = broken (missing controls printed).
"""
import re
import sys
import time
import uuid
from urllib.parse import urlparse

from playwright.sync_api import TimeoutError as PWTimeout
from playwright.sync_api import expect, sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8977").rstrip("/")
LOCAL = urlparse(BASE).hostname in ("localhost", "127.0.0.1")
ROOM = f"pwhost{uuid.uuid4().hex[:12]}"
QUESTION = "PW host controls question"


def join(browser, sockets, path, hours_later=0):
    """A new person: own storage, and a relay that is only this process."""
    context = browser.new_context(viewport={"width": 390, "height": 844})
    context.route(lambda url: not url.startswith(BASE), lambda route: route.abort())

    def relay(ws):
        sockets.append(ws)
        ws.on_message(lambda m: [other.send(m) for other in sockets if other is not ws])
        ws.on_close(lambda *_: sockets.remove(ws))

    context.route_web_socket("**/*", relay)
    page = context.new_page()
    if hours_later:
        page.clock.set_system_time(time.time() * 1000 + hours_later * 3600_000)
    page.set_default_timeout(20000)
    page.goto(f"{BASE}/{path}", wait_until="load", timeout=60000)
    return page


def ask(page, text):
    composer = page.get_by_placeholder("Ask a question")
    composer.fill(text)
    composer.press("Enter")
    expect(composer).to_have_value("")


def question(page, text):
    return page.locator('[id^="q-"]').filter(has_text=text)


def host_and_audience(browser):
    expect.set_options(timeout=20000)
    room, sockets = f"pwduo{uuid.uuid4().hex[:12]}", []
    host = join(browser, sockets, room)
    host.get_by_role("button", name="Open queue").click()
    tools = host.get_by_role("button", name=re.compile("Host tools"))
    tools.wait_for(state="visible")

    guest = join(browser, sockets, room)
    ask(guest, "PW first")
    expect(question(host, "PW first")).to_be_visible()
    expect(guest.get_by_role("button", name="Have a host key?")).to_be_visible()
    for control in ("delete post", "toggle pin", "toggle answered"):
        expect(guest.get_by_label(control)).to_have_count(0)
    print("ok   a visitor's question reaches the host; the visitor is no host")

    tools.click()
    host.get_by_role("button", name=re.compile("Pre-moderation")).click()
    expect(guest.get_by_text(re.compile("Pre-moderation is on"))).to_be_visible()
    ask(guest, "PW wanted")
    ask(guest, "PW unwanted")
    host.get_by_role("button", name="Review pending questions (2)").click()

    def pending(text, action):
        text_node = host.get_by_text(text, exact=True)
        row = text_node.locator("xpath=ancestor::*[.//button[text()='Approve']][1]")
        row.get_by_role("button", name=action).click()

    for page in (host, guest):
        expect(question(page, "wanted")).to_have_count(0)
    pending("PW unwanted", "Reject")
    pending("PW wanted", "Approve")
    expect(question(guest, "PW wanted")).to_be_visible()
    expect(question(guest, "PW unwanted")).to_have_count(0)
    print("ok   moderation: nothing goes live before approve; reject never does")

    question(host, "PW first").get_by_label("spotlight question").click()
    expect(guest.get_by_text(re.compile("NOW DISCUSSING"))).to_be_visible()
    screen = join(browser, sockets, f"{room}?present=1")
    expect(screen.get_by_text("PW first", exact=True)).to_be_visible()
    print("ok   spotlight reaches the audience and the present screen")

    host.get_by_label("Slow mode cooldown").select_option("60")
    expect(guest.get_by_text("Slow mode: one question every 60s")).to_be_visible()
    composer = guest.get_by_placeholder("Ask a question")
    composer.fill("PW too soon")
    composer.press("Enter")
    expect(guest.get_by_text(re.compile("Slow mode is on")).first).to_be_visible()
    expect(composer).to_have_value("PW too soon")
    composer.fill("")
    print("ok   slow mode holds back a second question and keeps its text")

    late = join(browser, sockets, room, hours_later=25)
    expect(late.get_by_text(re.compile("Queue expired"))).to_be_visible()
    expect(late.get_by_placeholder("Queue expired")).to_be_disabled()
    expect(question(late, "PW first")).to_be_visible()
    print("ok   a 24-hour queue is read-only a day later, its questions still shown")

    host.get_by_role("button", name=re.compile("Close queue")).click()
    expect(guest.get_by_text(re.compile("Queue closed by host"))).to_be_visible()
    expect(guest.get_by_placeholder("Queue closed by host")).to_be_disabled()
    host.get_by_role("button", name=re.compile("Reopen queue")).click()
    expect(guest.get_by_placeholder("Ask a question")).to_be_enabled()
    print("ok   close stops the audience, reopen lets it back in")

    host.get_by_role("button", name=re.compile("Host key")).click()
    key = host.locator("input[readonly]").input_value()
    guest.get_by_role("button", name="Have a host key?").click()
    claim = guest.get_by_placeholder("Paste the queue's host key")
    claim.fill("h-wrong")
    guest.get_by_role("button", name="Claim host").click()
    expect(guest.get_by_text("Host key saved").first).to_be_visible()
    expect(guest.get_by_role("button", name=re.compile("Host tools"))).to_have_count(0)
    guest.get_by_role("button", name="Have a host key?").click()
    claim.fill(key)
    guest.get_by_role("button", name="Claim host").click()
    expect(guest.get_by_role("button", name=re.compile("Host tools"))).to_be_visible()
    expect(question(guest, "PW wanted").get_by_label("delete post")).to_be_visible()
    print("ok   the host key makes another browser host; a wrong key does not")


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
    if LOCAL:
        host_and_audience(browser)
    browser.close()
