// The Gun relays the app syncs through. Kept apart from gun.js so tests and
// scripts can read it without starting Gun.
//
// Only Dawn-owned relays belong here: the third-party community relays this
// list used to hold all died without notice (2026-12) and queues stopped
// syncing. Source of this one: github.com/hectorchanht/openmic-relay.
export const DEFAULT_PEERS = ['https://openmic-relay.gowithin.workers.dev/gun'];

// NEXT_PUBLIC_GUN_PEERS (comma-separated URLs) replaces the defaults.
export const resolvePeers = (env) => {
  const list = (env || '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_PEERS;
};
