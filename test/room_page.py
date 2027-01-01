"""The first step of a browser test: open a new queue and post a question."""


def open_and_ask(page, url, text):
    """Returns the card of the posted question."""
    page.goto(url, wait_until="load", timeout=60000)
    page.get_by_role("button", name="Open queue").click(timeout=30000)
    composer = page.get_by_placeholder("Ask a question")
    composer.fill(text)
    composer.press("Enter")
    card = page.locator('[id^="q-"]').filter(has_text=text)
    card.wait_for(state="visible", timeout=30000)
    return card
