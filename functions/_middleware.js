// Rooms (/<room>) and private pages (/u/<alias>) have no file of their own:
// Pages falls back to 404.html, which is the app shell, with status 404. The
// page works, but link checkers, crawlers and previews see a dead link. Same
// body, status 200 for those paths; every other 404 stays a 404.
// public/_routes.json keeps static files off this Function.
// Tests: test/room-status.test.mjs; live: .github/workflows/deploy.yml.
import { isQueuePath } from "../src/libs/url.js";

export async function serveQueue(request, next) {
  const res = await next();
  const isRead = request.method === "GET" || request.method === "HEAD";
  if (res.status !== 404 || !isRead || !isQueuePath(new URL(request.url).pathname)) return res;
  return new Response(res.body, { status: 200, headers: res.headers });
}

export async function onRequest(context) {
  return serveQueue(context.request, context.next);
}
