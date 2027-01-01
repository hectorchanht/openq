#!/usr/bin/env python3
"""Failing-if-broken: the first load of every page logs no React error.

The HTML is rendered once, at build time, and React compares it with the first
render in the visitor's browser. Text that depends on the clock differs as soon
as the two clocks do: the footer year, built at 04:00 UTC on 1 January, broke
every page for visitors still on 31 December (React errors #418, #423, #425).
So each page is loaded with the visitor's clock a year back, now and a year on.

    npm run build
    python3 test/serve-static.py 8977 out &
    python3 test/hydration.py http://localhost:8977

Works against a live site too; on localhost everything but the app is blocked.
Needs `pip install playwright` + `playwright install chromium`.
Exit code 0 = contract holds; 1 = broken (the errors are printed).
"""
import re
import sys
import time
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8977").rstrip("/")
LOCAL = urlparse(BASE).hostname in ("localhost", "127.0.0.1")
PATHS = ["/", "/opent1", "/settings"]  # index, the 404.html shell rooms use, a second page
YEAR = 366 * 24 * 3600
CLOCKS = {"a year back": -YEAR, "now": 0, "a year on": YEAR}
REACT_ERROR = re.compile(r"Minified React error #\d+|hydrat|did not match", re.I)
# React marks the nodes it has taken over, so this is true only once it ran.
HYDRATED = """() => {
  const footer = document.querySelector('footer');
  return !!footer && Object.keys(footer).some((k) => k.startsWith('__reactFiber$'));
}"""


def open_page(browser, path, offset, errors):
    context = browser.new_context(viewport={"width": 390, "height": 844})
    if LOCAL:
        context.route(lambda url: not url.startswith(BASE), lambda route: route.abort())
        context.route_web_socket("**/*", lambda ws: None)
    page = context.new_page()

    def note(text):
        if REACT_ERROR.search(text):
            errors.append(text.split(";")[0][:200])

    page.on("pageerror", lambda e: note(str(e)))
    page.on("console", lambda m: note(m.text) if m.type == "error" else None)
    page.clock.set_system_time(time.time() + offset)
    page.goto(BASE + path, wait_until="load", timeout=60000)
    return page


def main():
    failed = False
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for path in PATHS:
            for label, offset in CLOCKS.items():
                errors = []
                page = open_page(browser, path, offset, errors)
                page.wait_for_function(HYDRATED, timeout=20000)
                page.wait_for_timeout(500)  # errors are reported just after the commit
                year = page.evaluate("new Date().getFullYear()")
                print(f"{'FAIL' if errors else 'ok  '} {path} clock {label} ({year}) {errors or ''}")
                failed = failed or bool(errors)
                page.context.close()
        browser.close()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
