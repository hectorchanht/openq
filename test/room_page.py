"""What the browser tests of a room share: people, questions, a local relay."""
import time
from urllib.parse import urlsplit

from playwright.sync_api import expect


def open_and_ask(page, url, text):
    """Opens a new queue at url and returns the card of the posted question."""
    page.goto(url, wait_until="load", timeout=60000)
    page.get_by_role("button", name="Open queue").click(timeout=30000)
    composer = page.get_by_placeholder("Ask a question")
    composer.fill(text)
    composer.press("Enter")
    card = question(page, text)
    card.wait_for(state="visible", timeout=30000)
    return card


def join(browser, sockets, url, hours_later=0):
    """A new person: own storage, and a relay that is only this process."""
    origin = "{0.scheme}://{0.netloc}".format(urlsplit(url))
    context = browser.new_context(viewport={"width": 390, "height": 844})
    context.route(lambda u: not u.startswith(origin), lambda route: route.abort())

    def relay(ws):
        sockets.append(ws)
        ws.on_message(lambda m: [other.send(m) for other in sockets if other is not ws])
        ws.on_close(lambda *_: ws in sockets and sockets.remove(ws))  # a reload closes it twice

    context.route_web_socket("**/*", relay)
    page = context.new_page()
    if hours_later:
        page.clock.set_system_time(time.time() * 1000 + hours_later * 3600_000)
    page.set_default_timeout(20000)
    page.goto(url, wait_until="load", timeout=60000)
    return page


def ask(page, text):
    composer = page.get_by_placeholder("Ask a question")
    composer.fill(text)
    composer.press("Enter")
    expect(composer).to_have_value("")


def question(page, text):
    return page.locator('[id^="q-"]').filter(has_text=text)
