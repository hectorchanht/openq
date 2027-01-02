#!/usr/bin/env python3
"""Failing-if-broken: what people do in a queue shows up in the queue.

In one browser: open a queue, post a question, then upvote it, reply to it,
launch and vote in a poll, hide the question, and mark it answered. Each
action must be visible afterwards, and still be there after a reload.

Then between people: a visitor's upvote, reply and poll vote reach the host,
someone who joins later sees them too, and muting the visitor hides their
question from everyone but the host. A followed question's answer notifies
once, not on every visit.

The relay is this script passing messages between the pages (or a blocked
socket) and every other outside request is blocked, so nothing leaves the
machine. For that reason it runs against localhost only.

    npm run build
    python3 test/serve-static.py 8977 out &
    python3 test/room-interactions.py http://localhost:8977

Needs `pip install playwright` + `playwright install chromium`.
Exit code 0 = contract holds; 1 = broken (each failed action printed).
"""
import re
import sys
import uuid
from urllib.parse import urlparse

from playwright.sync_api import Error, expect, sync_playwright

from room_page import ask, join, open_and_ask, question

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


def send_reply(card):
    card.get_by_role("button", name="Reply", exact=True).click()
    card.locator("input, textarea").first.fill(REPLY)
    card.get_by_label("send reply").click()


def expect_reply_in_list(card):
    card.get_by_role("button", name=re.compile("1 reply")).click()
    expect(card.get_by_text(REPLY, exact=True)).to_be_visible(timeout=WAIT)


def launch_poll(page):
    page.get_by_role("button", name=re.compile("Host tools")).click()
    page.get_by_role("button", name=re.compile("New poll")).click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("Question", exact=True).fill(POLL)
    dialog.get_by_placeholder("Option 1").fill("Red")
    dialog.get_by_placeholder("Option 2").fill("Blue")
    dialog.get_by_role("button", name=re.compile("Launch poll")).click()
    dialog.wait_for(state="detached")


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    context = browser.new_context(viewport={"width": 1000, "height": 900})
    context.route(lambda url: not url.startswith(BASE), lambda route: route.abort())
    context.route_web_socket("**/*", lambda ws: ws.close())
    page = context.new_page()
    page.set_default_timeout(WAIT)

    card = open_and_ask(page, f"{BASE}/{ROOM}", QUESTION)

    def upvote():
        card.get_by_label("upvote", exact=True).click()
        expect(card.get_by_label(re.compile("^1 upvotes"))).to_be_visible(timeout=WAIT)

    def reply():
        send_reply(card)
        expect(card.get_by_text(REPLY, exact=True)).to_be_visible(timeout=WAIT)

    def poll():
        launch_poll(page)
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

    def reload():
        page.reload(wait_until="load")
        page.get_by_role("button", name=re.compile(r"^All\b|\bAll$")).first.click()
        expect(card.get_by_label(re.compile("^1 upvotes"))).to_be_visible(timeout=WAIT)
        expect_reply_in_list(card)
        expect(card.get_by_text(re.compile("hidden", re.I))).to_be_visible(timeout=WAIT)
        expect(page.get_by_text(re.compile("You voted .Blue"))).to_be_visible(timeout=WAIT)

    check("upvote raises the count", upvote)
    check("reply shows its text", reply)
    check("poll appears and takes a vote", poll)
    check("hidden question is marked for the host", hide)
    check("answered question leaves the open list", answered)
    check("all of it is still there after a reload", reload)
    context.close()

    def between_people():
        url, sockets = f"{BASE}/pwduo{uuid.uuid4().hex[:12]}", []
        host = join(browser, sockets, url)
        host.get_by_role("button", name="Open queue").click()
        host.get_by_role("button", name=re.compile("Host tools")).wait_for(state="visible")
        ask(host, "PW from host")
        guest = join(browser, sockets, url)
        ask(guest, "PW from guest")

        on_guest = question(guest, "PW from host")
        on_guest.get_by_label("upvote", exact=True).click()
        send_reply(on_guest)
        launch_poll(host)
        guest.get_by_role("button", name=re.compile("^Blue")).click()
        late = join(browser, sockets, url)
        for person in (host, late):
            seen = question(person, "PW from host")
            expect(seen.get_by_label(re.compile("^1 upvotes"))).to_be_visible(timeout=WAIT)
            expect_reply_in_list(seen)
            expect(person.get_by_text("· 1 vote", exact=True)).to_be_visible(timeout=WAIT)

        expect(question(late, "PW from guest")).to_be_visible(timeout=WAIT)
        host.get_by_role("button", name=re.compile("Authors")).click()
        # most votes first: the host's row, then the guest's
        host.get_by_role("button", name="Mute", exact=True).nth(1).click()
        expect(question(late, "PW from guest")).to_have_count(0, timeout=WAIT)
        expect(question(host, "PW from guest")).to_be_visible(timeout=WAIT)

        told = guest.get_by_text("Your followed question was answered")
        on_guest.get_by_label("follow this question").click()
        question(host, "PW from host").get_by_label("toggle answered").click()
        expect(told.first).to_be_visible(timeout=WAIT)
        guest.reload(wait_until="load")
        guest.get_by_role("button", name=re.compile(r"\bAll$")).click()
        expect(on_guest.get_by_text("answered", exact=True)).to_be_visible(timeout=WAIT)
        guest.wait_for_timeout(1000)
        # not expect(): it would wait until the notice fades by itself
        assert told.count() == 0, "an answer already announced notifies again after a reload"

    check("votes, replies, polls, mutes and answers reach other people", between_people)
    browser.close()

sys.exit(1 if failed else 0)
