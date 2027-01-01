#!/usr/bin/env python3
"""Static file server that mimics Cloudflare Pages' behaviour for the
static export: unknown paths are answered with the app's 404.html
(status 404) — which is the app shell — instead of the server's own
error page (python -m http.server serves ITS error page, which makes
client-side room routing untestable locally). In production
functions/_middleware.js turns that 404 into a 200 for room paths; that
is not mirrored here.

Usage: python3 test/serve-static.py [port] [directory]   (defaults 8977, out)
"""
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8977
ROOT = sys.argv[2] if len(sys.argv) > 2 else "out"


class PagesLikeHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_head(self):
        # Mirror SimpleHTTPRequestHandler's resolution: if the path maps
        # to a real file (or a directory with index.html), serve normally;
        # otherwise fall back to 404.html with a 404 status, like Pages.
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, "index.html")
        if not os.path.isfile(path):
            fallback = os.path.join(ROOT, "404.html")
            if os.path.isfile(fallback):
                body = open(fallback, "rb").read()
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self._body = body
                return None  # do_GET writes self._body below
        return super().send_head()

    def do_GET(self):
        self._body = None
        f = self.send_head()
        if self._body is not None:
            self.wfile.write(self._body)
        elif f:
            try:
                self.copyfile(f, self.wfile)
            finally:
                f.close()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), PagesLikeHandler).serve_forever()
