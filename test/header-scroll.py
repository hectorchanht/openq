#!/usr/bin/env python3
"""Failing-if-broken: the header leaves as you scroll down and the slim bar comes
back, pinned, on any scroll up (@dawn-studio/scroll-reveal-nav), on a 320px phone.

On the landing page and in a queue:
  1. At the top the header is in the page; on the landing page it is the full one
     with the sign-in field.
  2. 600px down, no part of it is on screen.
  3. A small scroll up pins one slim row at the top, in line with the page column,
     and nothing in the page moves. A dialog opened from it still opens and closes.
  4. Scrolling down again carries it away with the page.
  5. Back at the top the header is in the page again, whole.

The relay is this script and every other outside request is blocked, so it writes
to no live queue and also runs against production.

    npm run build
    python3 test/serve-static.py 8977 out &
    python3 test/header-scroll.py [http://localhost:8977]

Needs `pip install playwright` + `playwright install chromium`.
Exit code 0 = contract holds; 1 = broken (each failed check printed).
"""
import sys
import uuid

from playwright.sync_api import expect, sync_playwright

from room_page import ask, join

BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://openq.dawnstudio.app").rstrip("/")
MAX_SLIM_HEIGHT = 64
# What of the header is on screen: its visible cards, and where they are.
SHOWN = """() => [...document.querySelectorAll('header > div')]
  .filter((el) => getComputedStyle(el).visibility !== 'hidden')
  .map((el) => el.getBoundingClientRect())
  .filter((r) => r.height && r.bottom > 0 && r.top < innerHeight)
  .map((r) => ({ top: r.top, left: r.left, right: r.right, height: r.height }))"""
# Where the page's content starts, counted from the top of the page.
CONTENT = "() => document.querySelector('main').getBoundingClientRect().top + scrollY"

failed = []


def check(name, ok, got=""):
    print(f"{'ok  ' if ok else 'FAIL'} {name}{'' if ok else f' (got {got})'}", flush=True)
    if not ok:
        failed.append(name)


def scroll(page, *to):
    for y in to:
        # the nav reads the scroll in the next frame: wait for real frames, a fixed
        # time lets two scrolls of a slow machine fall into one
        page.evaluate("""async (y) => {
          window.scrollTo({ top: y, behavior: 'instant' });
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          await new Promise((done) => setTimeout(done, 30));
        }""", y)


def contract(page, where, full):
    scroll(page, 0)
    start, top = page.evaluate(CONTENT), page.evaluate(SHOWN)
    check(f"{where}: the header is in the page at the top", len(top) == 1, top)
    if full:
        check(f"{where}: full header with sign-in", top[0]["height"] > MAX_SLIM_HEIGHT
              and page.locator('header input[type="email"]').is_visible(), top)

    scroll(page, *range(40, 601, 40))
    down = page.evaluate(SHOWN)
    check(f"{where}: 600px down, the header is gone", down == [], down)

    scroll(page, 570)
    up = page.evaluate(SHOWN)
    main = page.evaluate("() => { const r = document.querySelector('main').getBoundingClientRect(); return [r.left, r.right] }")
    check(f"{where}: a scroll up pins one slim row", len(up) == 1 and 0 <= up[0]["top"] <= 16
          and up[0]["height"] <= MAX_SLIM_HEIGHT, up)
    check(f"{where}: it lines up with the page column", len(up) == 1
          and abs(up[0]["left"] - main[0]) < 1 and abs(up[0]["right"] - main[1]) < 1, (up, main))
    check(f"{where}: the page under it did not move", abs(page.evaluate(CONTENT) - start) < 1)
    check(f"{where}: no sideways scroll", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    if up:
        # one Escape closes one thing: no tooltip may be open where the mouse was left
        page.mouse.move(0, 0)
        expect(page.locator(".dc-tooltip:popover-open")).to_have_count(0)
        page.locator("header").get_by_label("Sign in / your account").click()
        dialog = page.get_by_role("dialog")
        expect(dialog.locator('input[type="email"]')).to_be_visible()
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)

    scroll(page, *range(600, 1201, 40))
    check(f"{where}: scrolling down carries it away", page.evaluate(SHOWN) == [], page.evaluate(SHOWN))

    scroll(page, 0)
    back = page.evaluate(SHOWN)
    check(f"{where}: back at the top, the same header", back == top, (back, top))


with sync_playwright() as pw:
    browser = pw.chromium.launch()

    page = join(browser, [], BASE)
    page.set_viewport_size({"width": 320, "height": 640})
    expect(page.get_by_text("Your private page")).to_be_visible()
    contract(page, "landing", full=True)

    page = join(browser, [], f"{BASE}/header-{uuid.uuid4().hex[:8]}")
    page.set_viewport_size({"width": 320, "height": 640})
    page.get_by_role("button", name="Open queue").click()
    for n in range(8):
        ask(page, f"Question {n}?")
    contract(page, "queue", full=False)
    browser.close()

print(f"{len(failed)} failed check(s) on {BASE}")
sys.exit(1 if failed else 0)
