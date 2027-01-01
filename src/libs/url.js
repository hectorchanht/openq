// URL helpers — the URL is the single source of truth for where the
// user is in OpenQ:
//
//   /                  the public board
//   /<room>            a queue (room names are single URL segments)
//   /u/<alias>         a private page
//   ?sort=&filter=     shareable view state on any of the above
//   ?present=1         projector mode for a room
//   #q-<postKey>       deep link to one question
//
// Everything here is a pure function (no window, no router) so the
// contract is unit-testable in node — test/url.test.mjs pins it.
// Components must build/parse URLs ONLY through these helpers
// (one function, one path): Header entry, ShareQR, claim/open-page,
// heap promotion, present mode and the deep-link share button all do.

// Names that can never be rooms or page aliases: real Next routes
// (src/pages), the Pages Function namespace, the private-page prefix,
// and every file in public/ (Pages serves those files directly, so a
// room with one of these names would be unreachable / would shadow it).
export const RESERVED_SEGMENTS = new Set([
  // src/pages + functions
  'settings', 'auth', 'api', 'u', '404', 'index', '_app', '_document',
  // public/
  '_routes.json',
  'favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png',
  'apple-touch-icon.png', 'og.png', 'robots.txt', 'sitemap.xml',
  'site.webmanifest', 'logo.png', 'logo.svg', 'logo-64.png', 'logo-128.png',
  'logo-a.svg', 'logo-b.svg', 'logo-c.svg', 'gun-logo.png',
  'icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
]);

export const isReservedSegment = (name) =>
  RESERVED_SEGMENTS.has(String(name || '').toLowerCase());

// The one name→segment sanitiser. Historical behaviour (Header entry):
// spaces are stripped, so "town hall" and "townhall" are the same room.
// Everything else is preserved verbatim (Gun node names depend on it);
// URL-encoding happens at path-build time, decoding at parse time.
export const nameToSegment = (name) => String(name || '').replace(/\s+/g, '');

const decodeSafe = (s) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

// Parse an asPath (path + optional query/hash) into the location atoms.
// Real routes/files (reserved segments) and multi-segment paths other
// than /u/<alias> are NOT rooms — they belong to their own pages.
export const parsePath = (asPath) => {
  const path = String(asPath || '/').split(/[?#]/)[0];
  const segs = path.split('/').filter(Boolean).map(decodeSafe);
  if (segs.length === 0) return { thread: '', alias: '' };
  if (segs[0].toLowerCase() === 'u') {
    return segs.length >= 2 && !isReservedSegment(segs[1])
      ? { thread: '', alias: segs[1] }
      : { thread: '', alias: '' };
  }
  if (segs.length === 1 && !isReservedSegment(segs[0])) {
    return { thread: segs[0], alias: '' };
  }
  return { thread: '', alias: '' };
};

// Does this request path belong to a room or a private page, so that the
// server answers 200 with the app shell (functions/_middleware.js)? A last
// segment with a file extension (/x.png, /.env) is a missing file: it stays
// 404, though the browser still opens a room of that name.
export const isQueuePath = (pathname) => {
  const { thread, alias } = parsePath(pathname);
  const last = decodeSafe(String(pathname || '').split('/').filter(Boolean).pop() || '');
  return Boolean(thread || alias) && !/\.[a-z][a-z0-9]{1,10}$/i.test(last);
};

export const roomPath = (name) => `/${encodeURIComponent(nameToSegment(name))}`;
export const aliasPath = (alias) => `/u/${encodeURIComponent(String(alias || ''))}`;

export const roomUrl = (origin, name) => `${origin}${roomPath(name)}`;
export const presentUrl = (origin, name) => `${origin}${roomPath(name)}?present=1`;

// Shareable link to one question: /<room>#q-<key>, /u/<alias>#q-<key>,
// or /#q-<key> on the public board.
export const questionUrl = (origin, { thread, alias, key }) => {
  const path = thread ? roomPath(thread) : alias ? aliasPath(alias) : '/';
  return `${origin}${path}#q-${encodeURIComponent(String(key || ''))}`;
};

export const parseQuestionHash = (hash) => {
  const m = /^#q-(.+)$/.exec(String(hash || ''));
  return m ? decodeSafe(m[1]) : null;
};

// ---- Shareable view state (?sort=&filter=&q=&present=) ----
// URL = STATE (standing Dawn rule): sort, status filter AND search
// text all live in the query; opening the URL reproduces the view.

export const VIEW_SORTS = ['top', 'newest'];
export const VIEW_FILTERS = ['open', 'answered', 'all'];
export const DEFAULT_VIEW = { sort: 'top', filter: 'open', present: false, q: '' };

export const parseViewQuery = (asPath) => {
  const raw = String(asPath || '').split(/[?#]/)[1] || '';
  const params = new URLSearchParams(raw.split('#')[0]);
  const sort = params.get('sort');
  const filter = params.get('filter');
  return {
    sort: VIEW_SORTS.includes(sort) ? sort : DEFAULT_VIEW.sort,
    filter: VIEW_FILTERS.includes(filter) ? filter : DEFAULT_VIEW.filter,
    present: params.get('present') === '1',
    q: params.get('q') || '',
  };
};

// Query string for a view state, omitting defaults (clean URLs).
export const buildViewQuery = ({ sort, filter, present, q } = {}) => {
  const params = new URLSearchParams();
  if (sort && sort !== DEFAULT_VIEW.sort) params.set('sort', sort);
  if (filter && filter !== DEFAULT_VIEW.filter) params.set('filter', filter);
  if (present) params.set('present', '1');
  if (q) params.set('q', q);
  return params.toString();
};

// ---- The single derivation: URL → full view state ----
//
// URL = STATE, sharpened (Hector 2026-11-29): state is DECIDED BY or
// INFERRED FROM the URL — derived, not mirrored. parseLocation is the
// one parse every consumer uses; it takes a full location string
// (path + query + hash, e.g. router.asPath or location.href's tail)
// and returns the complete view state. Absent params infer the
// documented defaults:
//
//   thread '' + alias ''  → the public board
//   sort 'top'            → 🔥 Top votes
//   filter 'open'         → 🟢 Open questions only
//   q ''                  → no search text
//   present false         → normal (non-projector) view
//   questionKey null      → no deep-linked question
//
// Because the state is a pure function of the URL, every page is
// shareable and refreshable, every time: opening the URL reproduces
// the view exactly, in any browser.
export const parseLocation = (loc) => {
  const s = String(loc || '/');
  const hashIdx = s.indexOf('#');
  const hash = hashIdx >= 0 ? s.slice(hashIdx) : '';
  const { thread, alias } = parsePath(s);
  const view = parseViewQuery(s);
  return { thread, alias, ...view, questionKey: parseQuestionHash(hash) };
};

// ---- Post-sign-in destination (openq:auth-next) ----

// Only same-origin absolute paths may be remembered as the post-sign-in
// destination: must start with a single "/", contain no backslash or
// whitespace/control characters, and not point back at the magic-link
// landing itself (loop guard).
export const isSafeNextPath = (p) => {
  if (typeof p !== 'string' || p.length === 0 || p.length > 512) return false;
  if (!p.startsWith('/') || p.startsWith('//')) return false;
  if (p.includes('\\') || /[\s\u0000-\u001f\u007f]/.test(p)) return false;
  const path = p.split(/[?#]/)[0];
  if (path === '/auth/magic' || path === '/auth') return false;
  return true;
};
