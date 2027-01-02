#!/usr/bin/env python3
"""Failing-if-broken: the app's controls come from @dawn-studio/components and
can be worked by keyboard on a 320px phone.

In each theme a host opens every dialog of a queue. Focus must start inside
(on the field to fill in, where there is one), Tab must stay inside, Escape and
a press outside must close it, and focus must return to the button that opened
it. A toast must leave the composer free, and show over an open dialog. The switch
must follow the app's accent colour when that changes. The CONTROLS at the end
each check one kind of control in the same way (.eslintrc.json refuses the Chakra
ones in the source).

The relay is this script and every other outside request is blocked, so it
runs against localhost only.

    npm run build
    python3 test/serve-static.py 8977 out &
    python3 test/kit-controls.py http://localhost:8977 [control ...]

Needs `pip install playwright` + `playwright install chromium`.
Exit code 0 = contract holds; 1 = broken (each failed check printed).
"""
import os
import re
import sys
import uuid
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

from playwright.sync_api import Error, expect, sync_playwright

from room_page import ask, join, question

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8977").rstrip("/")
if urlparse(BASE).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("localhost only: this test never writes to the live graph")
ONLY = sys.argv[2:]  # names from CONTROLS, for a quick run of one; the gate runs all
WAIT = 4000
SURFACE = {"dark": "#14141f", "light": "#f7fafc"}  # src/styles/kit.css
INSIDE = "() => !!document.activeElement.closest('dialog[open]')"
# Nothing lies over the middle of the element.
ON_TOP = """(el) => {
  const r = el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
}"""

failed = []


def check(name, action):
    if ONLY and name.split(": ")[1] not in ONLY:
        return
    try:
        action()
        print(f"ok   {name}", flush=True)
    except (Error, AssertionError) as e:
        failed.append(name)
        why = " | ".join(str(e).strip().splitlines()[:6])
        print(f"FAIL {name}: {why}", flush=True)
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::error title=kit-controls::{name}: {why}", flush=True)


def works_by_keyboard(page, opener, kind, first_field):
    opener.click()
    dialog = page.locator(f"dialog.{kind}[open]")
    expect(dialog).to_be_visible(timeout=WAIT)
    if first_field:
        expect(dialog.get_by_label(first_field, exact=True)).to_be_focused(timeout=WAIT)
    assert page.evaluate(INSIDE), "focus did not start inside"
    for key in ["Tab"] * 12 + ["Shift+Tab"] * 12:
        page.keyboard.press(key)
        assert page.evaluate(INSIDE), f"{key} left the dialog"
    box = dialog.bounding_box()
    assert box["x"] >= 0 and box["x"] + box["width"] <= 320, f"wider than the phone: {box}"
    assert dialog.evaluate("(d) => d.scrollWidth <= d.clientWidth"), "scrolls sideways"
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0, timeout=WAIT)
    expect(opener).to_be_focused(timeout=WAIT)
    opener.click()
    expect(dialog).to_be_visible(timeout=WAIT)
    page.mouse.click(160, 4)
    expect(dialog).to_have_count(0, timeout=WAIT)


def set_accent(page, colour):
    page.evaluate("(c) => document.documentElement.style.setProperty('--color-primary', c)", colour)


def nothing_hangs_out(page):
    out = page.evaluate("""() => [...document.querySelectorAll('button, a.dc-btn, input, select, textarea, .dc-badge')]
      .filter((el) => el.checkVisibility() && !el.closest('[aria-label="Sponsored links"]'))
      .filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; })
      .map((el) => el.getAttribute('aria-label') || el.textContent || el.placeholder)""")
    assert not out, f"off the phone's side: {out}"


def buttons(page, theme):
    """Tall enough, inside the phone, in the accent, and busy while they send."""
    nothing_hangs_out(page)
    expect(page.get_by_role("button", name="🎙 Present", exact=True)).to_have_class(re.compile("dc-btn"))
    low = page.evaluate("""() => [...document.querySelectorAll('.dc-btn:not(.dc-btn--icon)')]
      .filter((el) => el.checkVisibility() && el.offsetHeight < 40).map((el) => el.textContent)""")
    assert not low, f"under 40px: {low}"
    chosen = page.locator("[aria-pressed=true]", has_text="Open")
    set_accent(page, "rgb(0, 100, 0)")
    expect(chosen).to_have_css("background-color", "rgb(0, 100, 0)")

    page.goto(f"{BASE}/settings.html", wait_until="load")
    held = []
    page.route("**/api/verify-tip", held.append)
    page.get_by_placeholder("Gumroad license key").fill("PW-KEY")
    verify = page.get_by_role("button", name="Verify")
    verify.click()
    expect(verify).to_have_attribute("aria-busy", "true")
    expect(verify).to_be_disabled()
    expect(verify.locator(".dc-spinner")).to_be_visible()
    held[0].fulfill(json={"ok": False})
    expect(verify).to_be_enabled()
    assert len(held) == 1, "sent twice"


def icon_buttons(page, theme):
    """Square, big enough, named for a screen reader, and worked by keyboard."""
    for name in ("toggle ColorMode", "edit queue title", "upvote", "copy link to this question",
                 "toggle answered", "toggle pin", "delete post", "post"):
        el = page.get_by_label(name, exact=True).first
        expect(el).to_have_class(re.compile("dc-btn--icon"))
        size = el.evaluate("(el) => [el.offsetWidth, el.offsetHeight]")  # layout size: the header may be moving
        assert min(size) >= 40, f"{name} is {size}"
    nameless = page.evaluate("""() => [...document.querySelectorAll('button')].filter((el) =>
      !el.getAttribute('aria-label') && !el.textContent.trim()).length""")
    assert not nameless, f"{nameless} buttons have no name"
    nothing_hangs_out(page)
    upvote = page.get_by_label("upvote", exact=True).first
    upvote.press("Enter")
    voted = page.get_by_label("remove upvote").first
    expect(voted).to_have_attribute("aria-pressed", "true")
    expect(voted).to_be_focused()
    voted.press("Space")
    expect(page.get_by_label("remove upvote")).to_have_count(0)
    mode = page.get_by_label("toggle ColorMode")
    mode.press("Enter")
    expect(page.locator("html")).to_have_attribute("data-theme", "light" if theme == "dark" else "dark")
    expect(mode).to_be_focused()
    mode.press("Enter")


# Its label stands above it (beside it in a list of settings), the finger hits 44px, and 16px text keeps iOS from zooming in.
LABELLED = """(el) => {
  const label = el.labels[0], text = label && label.getBoundingClientRect(), box = el.getBoundingClientRect();
  return [!!label && text.height > 10 && (text.bottom <= box.top + 1 || text.right <= box.left + 1), box.height >= 44, parseFloat(getComputedStyle(el).fontSize) >= 16];
}"""


def fields(page, names):
    for name in names:
        el = page.get_by_label(name, exact=True)
        expect(el).to_be_visible()
        assert el.evaluate("(el) => !!el.closest('.dc-field')"), f"{name} is not the kit's"
        assert el.evaluate(LABELLED) == [True] * 3, f"{name}: label, height, text: {el.evaluate(LABELLED)}"
    nothing_hangs_out(page)


def inputs(page, theme):
    """A label above each, room for a finger, and the search can be emptied."""
    budget = page.get_by_label("Votes per person")
    budget.fill("7")
    expect(page.get_by_text("7 of 7 votes left")).to_be_visible()
    budget.fill("5")
    page.get_by_role("button", name="Host key", exact=False).click()
    fields(page, ["🔑 Your host key"])
    page.get_by_label("edit queue title").click()
    fields(page, ["Queue title", "Short description"])
    page.get_by_role("button", name="New poll").click()
    fields(page, ["Question", "Option 1", "Option 2"])
    page.keyboard.press("Escape")
    search = page.get_by_role("search").get_by_label("Search questions")
    search.fill("second")
    page.wait_for_url(re.compile("q=second"), wait_until="load")
    expect(question(page, "PW first")).to_have_count(0)
    page.get_by_role("button", name="Clear", exact=True).click()
    expect(search).to_have_value("")
    expect(question(page, "PW first")).to_be_visible()
    page.goto(f"{BASE}/settings.html", wait_until="load")
    fields(page, ["License key"])
    page.goto(f"{BASE}/", wait_until="load")
    fields(page, ["Queue name", "Email address"])


def textareas(page, theme):
    """One line until there is more to say, then it grows; Shift+Enter breaks the line."""
    fields(page, ["Your question"])
    composer = page.get_by_label("Your question")
    one_line = composer.bounding_box()["height"]
    assert one_line <= 60, f"the empty composer is {one_line}px tall"
    composer.fill("line\n" * 4)
    assert composer.bounding_box()["height"] > one_line + 40, "it does not grow"
    composer.fill("line\n" * 40)
    assert composer.bounding_box()["height"] <= 200, "it covers the questions"
    composer.fill("")
    expect(composer).to_have_css("height", f"{one_line:g}px")
    card = question(page, "PW first")
    card.get_by_role("button", name="Reply", exact=True).click()
    reply = card.get_by_label("Reply as host", exact=True)
    expect(reply).to_be_focused()
    fields(page, ["Reply as host"])
    reply.press_sequentially("one")
    reply.press("Shift+Enter")
    reply.press_sequentially("two")
    expect(reply).to_have_value("one\ntwo")
    reply.press("Enter")
    expect(card.get_by_role("button", name=re.compile("1 reply"))).to_be_visible()


def selects(page, theme):
    """Labelled, and a choice changes the queue."""
    fields(page, ["🐢 Slow mode"])
    slow = page.get_by_label("🐢 Slow mode")
    slow.select_option("30")
    expect(page.get_by_text("slow mode 30s")).to_be_visible()
    slow.select_option("0")
    sort = page.get_by_role("combobox", name="Sort questions")
    assert sort.evaluate("(el) => !!el.closest('.dc-field')"), "sort is not the kit's"
    sort.select_option("newest")
    expect(page).to_have_url(re.compile("sort=newest"))
    page.goto(f"{BASE}/pwkit{uuid.uuid4().hex[:12]}", wait_until="load")
    page.get_by_role("button", name="Open queue").wait_for(timeout=20000)
    fields(page, ["Open for"])


def badges(page, theme):
    """A status reads without its colour (it has a shape) and stays 13px in small print."""
    page.get_by_role("button", name="📋 All").click()
    card = question(page, "PW second")
    card.get_by_label("toggle answered").click()
    badge = card.locator(".dc-badge", has_text="answered")
    expect(badge).to_be_visible()
    look = badge.evaluate("(el) => [getComputedStyle(el, '::before').clipPath, parseFloat(getComputedStyle(el).fontSize)]")
    assert look[0].startswith("circle") and look[1] >= 13, f"shape and size: {look}"
    card.get_by_label("toggle hidden").click()
    hidden = card.locator(".dc-badge", has_text="hidden").evaluate("(el) => getComputedStyle(el, '::before').clipPath")
    assert hidden.startswith("polygon"), f"hidden looks like answered: {hidden}"
    nothing_hangs_out(page)
    card.get_by_label("toggle hidden").click()
    card.get_by_label("toggle answered").click()


def tooltips(page, theme):
    """Shown by keyboard and by mouse, inside the phone; Escape hides it and keeps the queue."""
    url = page.url
    page.mouse.move(0, 0)  # a pointer that leaves the button hides the tooltip, the keyboard's too
    page.wait_for_timeout(500)
    pin = question(page, "PW first").get_by_label("toggle pin")
    tip = page.locator(".dc-tooltip:popover-open", has_text="Pin to top")
    question(page, "PW first").get_by_label("toggle hidden").focus()
    page.keyboard.press("Tab")
    expect(pin).to_be_focused()
    expect(tip).to_be_visible()
    box = tip.bounding_box()
    assert box["x"] >= 0 and box["x"] + box["width"] <= 320, f"off the phone: {box}"
    described = pin.evaluate("(el) => document.getElementById(el.getAttribute('aria-describedby'))?.textContent")
    assert described == "Pin to top", f"a screen reader hears {described!r}"
    page.keyboard.press("Escape")
    expect(tip).to_have_count(0)
    assert page.url == url, "Escape left the queue"
    pin.hover()
    expect(tip).to_be_visible()
    page.mouse.move(0, 0)
    expect(tip).to_have_count(0)


def skeletons(page, theme):
    """A queue that loads shows its shape; with reduced motion the shape stays and the shimmer goes."""
    shape = page.locator("[aria-label='Loading queue…'] .dc-skeleton")
    for motion, moves in (("no-preference", "dc-shimmer"), ("reduce", "none")):
        page.emulate_media(reduced_motion=motion)
        page.goto(f"{BASE}/pwkit{uuid.uuid4().hex[:12]}", wait_until="commit")
        expect(shape).to_have_count(3)
        expect(shape.first).to_have_css("animation-name", moves)
    page.emulate_media(reduced_motion="no-preference")


def progress(page, theme):
    """On the projector each poll option is a named bar that follows the votes and the accent."""
    page.get_by_role("button", name="New poll").click()
    for field, text in (("Question", "Which colour?"), ("Option 1", "Red"), ("Option 2", "Blue")):
        page.get_by_label(field, exact=True).fill(text)
    page.get_by_role("button", name="Launch poll").click()
    vote = page.get_by_role("button", name=re.compile("^Blue"))
    vote.wait_for()
    screen = page.context.new_page()
    screen.goto(f"{page.url.split('?')[0]}?present=1", wait_until="load")
    red, blue = (screen.get_by_role("progressbar", name=re.compile(f"^{name}")) for name in ("Red", "Blue"))
    expect(blue).to_have_js_property("value", 0)
    vote.click()
    expect(blue).to_have_js_property("value", 100)
    expect(red).to_have_js_property("value", 0)
    assert blue.evaluate("(el) => !!el.closest('.dc-progress')"), "not the kit's"
    set_accent(screen, "rgb(0, 100, 0)")
    fill = blue.evaluate("(el) => getComputedStyle(el.parentElement).getPropertyValue('--dc-accent').trim()")
    assert fill == "rgb(0, 100, 0)", f"the bar keeps {fill}"
    screen.close()


def avatars(page, theme):
    """Each author has a picture and a name; the same author looks the same everywhere."""
    page.get_by_role("button", name=re.compile("Authors")).click()
    faces = page.locator(".dc-avatar")
    expect(faces.nth(1)).to_be_visible()  # the author's row, and a question
    seen = faces.evaluate_all("""(els) => els.map((el) => [el.getAttribute('role'), el.getAttribute('aria-label'),
      el.querySelector('img').naturalWidth > 0, getComputedStyle(el).backgroundColor, el.querySelector('img').src].join())""")
    assert len(set(seen)) == 1, f"one author, several faces: {set(seen)}"
    role, name, drawn = seen[0].split(",")[:3]
    assert role == "img" and name not in ("", "Anonymous") and drawn == "true", f"face: {seen[0]}"


expect.set_options(timeout=10000)
CONTROLS = [buttons, icon_buttons, inputs, textareas, selects, badges, tooltips, skeletons, progress, avatars]


def run_theme(browser, theme):
    page = join(browser, [], f"{BASE}/")
    page.set_default_timeout(WAIT)
    page.set_viewport_size({"width": 320, "height": 700})
    page.evaluate(
        """(t) => {
          localStorage.setItem('chakra-ui-color-mode', t);
          localStorage.setItem('dawn_supporter', '1');
        }""", theme)
    room = f"{BASE}/pwkit{uuid.uuid4().hex[:12]}"
    page.goto(room, wait_until="load")
    page.get_by_role("button", name="Open queue").click(timeout=20000)
    page.get_by_role("button", name=re.compile("Host tools")).click()
    ask(page, "PW first question")
    ask(page, "PW second question")

    def button(name):
        return page.get_by_role("button", name=name).first

    def theme_reaches_the_kit():
        surface = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--dc-surface').trim()")
        assert surface == SURFACE[theme], f"surface is {surface!r}"

    check(f"{theme}: the kit wears the theme", theme_reaches_the_kit)

    def composer_stays_free():
        expect(page.locator(".dc-toast", has_text="Question posted").first).to_be_visible(timeout=WAIT)
        for control in (page.get_by_placeholder("Ask a question"), page.locator("header")):
            assert control.evaluate(ON_TOP), "a toast covers it"

    check(f"{theme}: a toast covers neither composer nor header", composer_stays_free)
    for name, opener, kind, field in [
        ("account dialog", "Sign in / your account", "dc-dialog", None),
        ("QR dialog", "QR join", "dc-dialog", None),
        ("poll dialog", "New poll", "dc-dialog", "Question"),
        ("merge dialog", "merge", "dc-dialog", None),
        ("thought heap", "Thought heap", "dc-sheet", "New thought"),
    ]:
        check(f"{theme}: {name}", lambda: works_by_keyboard(page, button(opener), kind, field))

    def warning_over_dialog():
        if page.locator("dialog[open]").count() == 0:
            button("New poll").click()
        button("Launch poll").click()
        toast = page.locator(".dc-toast", has_text="Give the poll a question")
        expect(toast).to_be_visible(timeout=WAIT)
        assert toast.evaluate(ON_TOP), "the dialog covers the toast"

    check(f"{theme}: a warning shows over the open dialog", warning_over_dialog)

    def switch():
        page.goto(f"{BASE}/settings.html", wait_until="load")
        control = page.get_by_role("switch", name="Hide sponsored strip")
        expect(control).to_have_class(re.compile("dc-switch"), timeout=WAIT)
        expect(control).to_have_attribute("aria-checked", "false")
        control.press("Space")
        expect(control).to_have_attribute("aria-checked", "true")
        assert page.evaluate("localStorage.getItem('dawn_sponsored_hidden')"), "not saved"
        set_accent(page, "rgb(0, 128, 0)")
        expect(control).to_have_css("background-color", "rgb(0, 128, 0)")

    check(f"{theme}: the switch saves, and follows a changed accent", switch)

    page.set_default_timeout(10000)
    if ONLY:
        page.wait_for_timeout(1500)  # Gun writes the questions to this browser a moment later
    for control in [c for c in CONTROLS if not ONLY or c.__name__ in ONLY]:
        page.goto(room, wait_until="load")
        page.get_by_role("button", name=re.compile("Host tools")).click(timeout=20000)
        check(f"{theme}: {control.__name__}", lambda: control(page, theme))
    page.context.close()


def run(theme):
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        run_theme(browser, theme)
        browser.close()


with ThreadPoolExecutor() as themes:  # side by side, each with its own browser
    list(themes.map(run, ("dark", "light")))

sys.exit(1 if failed else 0)
