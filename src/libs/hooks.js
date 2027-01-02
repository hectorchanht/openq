import { createNavMachine } from '@dawn-studio/scroll-reveal-nav';
import React from 'react';
import { useAtom } from 'jotai';
import gun from './gun';
import { playBeep } from './helpers';
import { hostKeyBumpAtom } from './jotaiAtoms';
import { liveTree } from './liveTree';

export const useFocus = () => {
  const htmlElRef = React.useRef(null)
  const setFocus = React.useCallback(() => { htmlElRef.current && htmlElRef.current.focus() }, [])

  return [htmlElRef, setFocus]
}

// The Dawn scroll nav (@dawn-studio/scroll-reveal-nav) for a React header: the
// header leaves with the page on the way down and a slim bar comes back, pinned,
// on any scroll up. `ref` goes on the header in the page flow. `ride` is null
// while nothing is pinned, else the px (0 or less) the bar has ridden away;
// `height` is the header's own, to hold its place while it is pinned.
// The package's own DOM binding pins the header itself; here the full landing
// header is half a phone screen, so the app pins the slim bar instead.
export const useScrollRevealNav = () => {
  const ref = React.useRef(null);
  const machineRef = React.useRef(null);
  const heightRef = React.useRef(0);
  const [ride, setRide] = React.useState(null);
  const apply = React.useCallback(({ mode, translateY }) => {
    setRide(mode === 'floating' ? translateY : null);
  }, []);
  React.useEffect(() => {
    const height = () => {
      const el = ref.current;
      heightRef.current = el.offsetHeight;
      return el.offsetHeight + parseFloat(getComputedStyle(el).marginBottom);
    };
    const machine = machineRef.current = createNavMachine({ height: height() });
    machine.reset(window.scrollY);
    let raf = 0;
    const measure = () => {
      raf = 0;
      // a dialog opened from the bar lives in the bar: keep it until it closes
      if (document.querySelector('dialog[open]')) return;
      machine.setHeight(height()); // it changes with the room, the sign-in state, the width
      apply(machine.scrollTo(window.scrollY));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(measure); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [apply]);
  // keyboard focus in a bar that is riding away brings it back
  const reveal = React.useCallback(() => {
    if (machineRef.current?.state.mode === 'floating') apply(machineRef.current.reveal());
  }, [apply]);
  return { ref, ride, height: heightRef.current, reveal };
}

// Tracks whether the Gun relay websocket is actually open.
// Polls the peer wire state instead of relying on 'hi'/'bye' events,
// which can fire before a component mounts (race = stuck offline).
export const useRelayOnline = () => {
  // null = still checking (first paint); true/false once measured.
  // Starting at null avoids flashing a false "offline" before the first tick.
  const [online, setOnline] = React.useState(null);
  React.useEffect(() => {
    const countOpenPeers = () => {
      try {
        const root = (gun.back && gun.back(-1)) || gun;
        const peers = (root._ && root._.opt && root._.opt.peers) || {};
        return Object.values(peers).filter(
          (p) => p && p.wire && p.wire.readyState === 1
        ).length;
      } catch {
        return 0;
      }
    };
    const tick = () => setOnline(countOpenPeers() > 0);
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }, []);
  return online;
}

// Confirmed-offline: true only after the relay has been continuously
// unreachable for OFFLINE_GRACE_MS. The first tick on page load almost
// always sees 0 peers (socket still connecting) — without the grace period
// the error UI would flash spuriously on every fresh load.
const OFFLINE_GRACE_MS = 5000;
export const useRelayOfflineConfirmed = () => {
  const online = useRelayOnline();
  const [confirmed, setConfirmed] = React.useState(false);
  React.useEffect(() => {
    if (online !== false) {
      setConfirmed(false);
      return;
    }
    const id = setTimeout(() => setConfirmed(true), OFFLINE_GRACE_MS);
    return () => clearTimeout(id);
  }, [online]);
  return confirmed;
};

// ---- Event Q&A: thread meta / host / expiry ----

const randId = (prefix) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// Anonymous voter identity for upvotes. One per browser, persisted.
export const getVoterId = () => {
  if (typeof window === 'undefined') return 'ssr';
  let vid = window.localStorage.getItem('rg_vid');
  if (!vid) {
    vid = randId('v');
    window.localStorage.setItem('rg_vid', vid);
  }
  return vid;
};

const getStoredHostId = (thread) => {
  if (typeof window === 'undefined' || !thread) return null;
  return window.localStorage.getItem(`rg_host_${thread}`);
};

const parseMutedAuthors = (d) =>
  Object.fromEntries(Object.entries(d.mutedAuthors || {}).filter(([, v]) => v).map(([k]) => [k, 1]));

// Subscribes to t/<thread>/meta. The first visitor to a thread with no meta
// becomes host by creating it (see createThread).
// NOTE: expiry is client-enforced. Gun has no server-side TTL, so every
// client just hides/disables UI past expiresAt — a modified client could
// still read/write. Treat it as a UX feature, not a security boundary.
// Same caveat applies to ALL host controls (pin/delete/close/answered/hidden:
// any client can write these nodes directly).
export const useThreadMeta = (thread) => {
  const [meta, setMeta] = React.useState(null);
  const [loaded, setLoaded] = React.useState(false);
  const [grace, setGrace] = React.useState(false);
  const [hostId, setHostId] = React.useState(null);
  const [bump, setBump] = useAtom(hostKeyBumpAtom);

  // Host key lives in localStorage. The bump atom refreshes every
  // useThreadMeta instance when createThread() or claimHost() is
  // called from any of them.
  React.useEffect(() => {
    setHostId(getStoredHostId(thread));
  }, [thread, bump]);

  React.useEffect(() => {
    setMeta(null);
    setLoaded(false);
    setGrace(false);
    if (!thread) return;
    const g = setTimeout(() => setGrace(true), 1500); // let network data arrive first
    const fallback = setTimeout(() => setLoaded(true), 4000); // .on may never fire for empty nodes
    const stop = liveTree(`t/${thread}/meta`, (d) => {
      setLoaded(true);
      setMeta(d.hostId
        ? {
            hostId: d.hostId,
            createdAt: d.createdAt || 0,
            expiresAt: d.expiresAt ?? null,
            closed: !!d.closed,
            pinnedKey: d.pinnedKey || null,
            // additive fields — older rooms simply don't have them
            title: d.title || null,
            desc: d.desc || null,
            discussingKey: d.discussingKey || null,
            slowModeSec: d.slowModeSec || 0,
            moderated: !!d.moderated,
            mutedAuthors: parseMutedAuthors(d),
            // vote budget per browser: 0 = unlimited, undefined = default 5
            voteBudget: d.voteBudget == null ? 5 : d.voteBudget,
          }
        : null);
    });
    return () => { clearTimeout(g); clearTimeout(fallback); stop(); };
  }, [thread]);

  const isHost = !!meta && !!hostId && meta.hostId === hostId;
  const expired = !!meta && meta.expiresAt != null && Date.now() > meta.expiresAt;
  const closed = !!meta && !!meta.closed;
  const readOnly = expired || closed;
  const needsCreation = !!thread && grace && loaded && !meta;

  const createThread = (ttlMs) => {
    if (!thread || meta) return;
    const id = getStoredHostId(thread) || randId('h');
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`rg_host_${thread}`, id);
    }
    setBump((b) => b + 1); // refresh hostId in every useThreadMeta instance
    gun.get(`t/${thread}/meta`).put({
      hostId: id,
      createdAt: Date.now(),
      expiresAt: ttlMs ? Date.now() + ttlMs : null,
      closed: false,
    });
  };

  const updateMeta = (patch) => {
    if (thread) gun.get(`t/${thread}/meta`).put(patch);
  };

  const claimHost = (id) => {
    if (!thread) return;
    const clean = String(id || '').trim();
    if (!clean) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`rg_host_${thread}`, clean);
    }
    setBump((b) => b + 1); // refresh hostId in every useThreadMeta instance
  };

  return { meta, loaded, isHost, expired, closed, readOnly, needsCreation, createThread, updateMeta, hostId, claimHost };
}

// Mute/unmute an author for a thread (host only, client-enforced like all
// host controls). Stored at t/<thread>/meta/mutedAuthors = {voterId: 1}.
// Muted authors' posts are hidden from everyone except the host.
export const setMutedAuthor = (thread, voterId, muted) => {
  if (!thread || !voterId) return;
  const mnode = gun.get(`t/${thread}/meta`).get('mutedAuthors');
  if (muted) {
    mnode.put({ [voterId]: 1 });
  } else {
    mnode.get(voterId).put(null);
  }
};

// ---- Posts / votes / status / authors ----

// 'meta', 'v', 'st', 'a', 'p', 'r', 'polls' are sub-nodes of a thread (host
// meta, vote tallies, post status, author ids, moderation-pending posts,
// replies, live polls) — they show up in the parent's .on() data but are not
// posts. Adding 'p'/'r'/'polls' keeps old + new threads both working.
const SKIP_KEYS = new Set(['_', 'meta', 'v', 'st', 'a', 'p', 'r', 'polls']);

const parsePosts = (d) =>
  d && Object.entries(d)
    .map(([k, v]) => {
      if (SKIP_KEYS.has(k)) return null;
      return { key: k, datetime: k, text: v };
    })
    .filter(Boolean);

// Raw posts at t/<thread> (or the public board / holy page path).
export const usePosts = (thread, alias) => {
  const [posts, setPosts] = React.useState([]);
  const path = React.useMemo(
    () => thread
      ? `t/${thread}`
      : alias
        ? `u/${alias}`
        : 'd/public',
    [thread, alias]
  );
  React.useEffect(() => {
    setPosts([]);
    // Private pages (u/<alias>) live on the plain graph node now: page
    // ownership is the server-side email claim (see SignInPanel), not a
    // Gun user keypair — Gun accounts are gone.
    const node = gun.get(path);
    node.on((d) => setPosts(parsePosts(d) || []));
    return () => node.off();
  }, [path, alias]);
  return posts;
};

// The t/<thread>/<kind>/<postKey> node of every live question, by postKey.
// Votes and status are written by full path, so t/<thread>/<kind> itself holds
// no link to them: the keys come from the questions.
export const liveQuestionNodes = (thread, kind, onChange) =>
  liveTree(`t/${thread}`, onChange, {
    link: (key, text) => (SKIP_KEYS.has(key) || text == null ? undefined : `t/${thread}/${kind}/${key}`),
  });

const useQuestionNodes = (thread, kind) => {
  const [nodes, setNodes] = React.useState({});
  React.useEffect(() => {
    setNodes({});
    if (!thread) return;
    return liveQuestionNodes(thread, kind, setNodes);
  }, [thread, kind]);
  return nodes;
};

// Vote tallies at t/<thread>/v/<postKey> = {voterId: 1}.
export const useVotes = (thread) => useQuestionNodes(thread, 'v');

export const countKeys = (o) => {
  if (!o || typeof o !== 'object') return 0;
  return Object.keys(o).filter((k) => k !== '_' && o[k]).length;
};

// Per-post status at t/<thread>/st/<postKey> = {answered, hidden, flags: {voterId: 1}}.
export const usePostStatus = (thread) => useQuestionNodes(thread, 'st');

// Author ids at t/<thread>/a/<postKey> = voterId (additive; old posts lack it).
export const useAuthors = (thread) => {
  const [authors, setAuthors] = React.useState({});
  React.useEffect(() => {
    setAuthors({});
    if (!thread) return;
    const anode = gun.get(`t/${thread}/a`);
    anode.on((d) => {
      const out = {};
      if (d) {
        Object.entries(d).forEach(([k, v]) => {
          if (k !== '_' && typeof v === 'string') out[k] = v;
        });
      }
      setAuthors(out);
    });
    return () => anode.off();
  }, [thread]);
  return authors;
};

// Host notification: browser Notification + subtle beep when a new question
// arrives while enabled. Permission is requested only when the host toggles it.
export const useNewQuestionNotify = (thread) => {
  const [enabled, setEnabled] = React.useState(false);
  const [supported] = React.useState(
    () => typeof window !== 'undefined' && 'Notification' in window
  );
  const posts = usePosts(thread, null);
  const authors = useAuthors(thread);
  const mine = getVoterId();
  const seenRef = React.useRef(new Set());
  const primedRef = React.useRef(false);

  // restore the host's previous choice
  React.useEffect(() => {
    if (!thread || typeof window === 'undefined') return;
    if (
      window.localStorage.getItem(`rg_notify_${thread}`) === '1' &&
      supported &&
      Notification.permission === 'granted'
    ) {
      setEnabled(true);
    }
  }, [thread, supported]);

  // prime the seen-set on enable so only NEW questions notify
  React.useEffect(() => {
    if (enabled && !primedRef.current) {
      seenRef.current = new Set(posts.map((p) => p.key));
      primedRef.current = true;
    }
    if (!enabled) primedRef.current = false;
  }, [enabled, posts]);

  React.useEffect(() => {
    if (!enabled || !thread) return;
    posts.forEach((p) => {
      if (seenRef.current.has(p.key)) return;
      seenRef.current.add(p.key);
      if (!primedRef.current) return; // first sync after enable — already primed above
      if (authors[p.key] && authors[p.key] === mine) return; // my own post
      try {
        // eslint-disable-next-line no-new
        new Notification(`🎤 New question — t/${thread}`, {
          body: String(p.text).slice(0, 140),
        });
      } catch {
        /* notifications blocked — beep still plays */
      }
      playBeep();
    });
  }, [posts, authors, enabled, thread, mine]);

  // returns 'ok' | 'denied' | 'unsupported'
  const toggle = async () => {
    if (enabled) {
      setEnabled(false);
      try {
        window.localStorage.removeItem(`rg_notify_${thread}`);
      } catch { /* ignore */ }
      return 'ok';
    }
    if (!supported) return 'unsupported';
    let perm = Notification.permission;
    if (perm === 'default') {
      try {
        perm = await Notification.requestPermission();
      } catch {
        perm = 'denied';
      }
    }
    if (perm !== 'granted') return 'denied';
    seenRef.current = new Set(posts.map((p) => p.key));
    primedRef.current = true;
    setEnabled(true);
    try {
      window.localStorage.setItem(`rg_notify_${thread}`, '1');
    } catch { /* ignore */ }
    return 'ok';
  };

  return { enabled, supported, toggle };
};

// ---- Pre-moderation queue ----

// Pending posts awaiting host approval at t/<thread>/p/<postKey> = text.
// Only used when meta.moderated is on; audience posts go here instead of
// the main node. Author ids are still recorded at a/<postKey>.
export const usePending = (thread) => {
  const [pending, setPending] = React.useState([]);
  React.useEffect(() => {
    setPending([]);
    if (!thread) return;
    const node = gun.get(`t/${thread}/p`);
    node.on((d) => {
      if (!d) {
        setPending([]);
        return;
      }
      setPending(
        Object.entries(d)
          .map(([k, v]) => (k === '_' ? null : { key: k, text: v }))
          .filter(Boolean)
      );
    });
    return () => node.off();
  }, [thread]);
  return pending;
};

// Host approves a pending post: copy it into the main thread node (votes,
// flags, answered then apply to it) and remove it from the queue.
export const approvePending = (thread, key, text) => {
  if (!thread || !key) return;
  gun.get(`t/${thread}`).put({ [key]: text });
  gun.get(`t/${thread}/p`).get(key).put(null);
};

// Host rejects a pending post: drop it from the queue and clear its author stamp.
export const rejectPending = (thread, key) => {
  if (!thread || !key) return;
  gun.get(`t/${thread}/p`).get(key).put(null);
  gun.get(`t/${thread}/a`).get(key).put(null);
};

// ---- Replies (threaded discussion) ----

// Replies live at t/<thread>/r/<postKey>/<replyKey> (one level only).
// Two shapes exist: legacy plain-string replies (host-only era — always
// rendered with a HOST badge) and {text, by} objects (by = hostId for host
// replies, voterId for audience replies). Writes are client-enforced like
// all host controls.
export const useReplies = (thread) => {
  const [replies, setReplies] = React.useState({});
  React.useEffect(() => {
    setReplies({});
    if (!thread) return;
    return liveTree(`t/${thread}/r`, (d) => {
      const out = {};
      Object.entries(d).forEach(([pk, rv]) => {
        if (!rv || typeof rv !== 'object') return;
        const list = Object.entries(rv)
          .map(([rk, v]) => {
            if (typeof v === 'string') return { key: rk, text: v, by: null }; // legacy: host
            if (v && typeof v === 'object' && typeof v.text === 'string') {
              return { key: rk, text: v.text, by: v.by || null };
            }
            return null;
          })
          .filter(Boolean)
          .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
        if (list.length) out[pk] = list;
      });
      setReplies(out);
    });
  }, [thread]);
  return replies;
};

export const addReply = (thread, postKey, replyKey, text, authorId) => {
  if (!thread || !postKey || !replyKey || !text) return;
  gun.get(`t/${thread}/r`).get(postKey).put({ [replyKey]: { text, by: authorId || null } });
};

export const deleteReply = (thread, postKey, replyKey) => {
  if (!thread || !postKey || !replyKey) return;
  gun.get(`t/${thread}/r`).get(postKey).get(replyKey).put(null);
};

// ---- Merge duplicates ----

// Marks sourceKey as merged into targetKey (st/<sourceKey> = {mergedInto}).
// Gun merges objects on put, so existing status fields (answered, flags)
// are preserved.
export const mergeInto = (thread, sourceKey, targetKey) => {
  if (!thread || !sourceKey || !targetKey || sourceKey === targetKey) return;
  gun.get(`t/${thread}/st`).get(sourceKey).put({ mergedInto: targetKey });
};

export const unmerge = (thread, sourceKey) => {
  if (!thread || !sourceKey) return;
  gun.get(`t/${thread}/st`).get(sourceKey).get('mergedInto').put(null);
};

// ---- Live polls ----

// Poll defs live at t/<thread>/polls/<pollId> =
//   {q, options: {0: "a", 1: "b"}, by, createdAt, closed}.
// Votes live at t/<thread>/polls/<pollId>/votes/<voterId> = optionIndex
// (one vote per browser, changeable while the poll is open).
// Client-enforced like all host controls: host-only creation is a UI
// convention, and a closed poll only disables voting in this client.
export const createPoll = (thread, pollId, { q, options, by }) => {
  if (!thread || !pollId || !q || !options || options.length < 2) return;
  const opts = {};
  options.slice(0, 6).forEach((o, i) => { opts[i] = o; });
  gun.get(`t/${thread}/polls`).put({
    [pollId]: { q, options: opts, by: by || null, createdAt: Date.now(), closed: false },
  });
};

export const votePoll = (thread, pollId, idx) => {
  if (!thread || !pollId || idx == null) return;
  gun.get(`t/${thread}/polls`).get(pollId).get('votes').put({ [getVoterId()]: idx });
};

export const setPollClosed = (thread, pollId, closed) => {
  if (!thread || !pollId) return;
  gun.get(`t/${thread}/polls`).get(pollId).put({ closed: !!closed });
};

export const deletePoll = (thread, pollId) => {
  if (!thread || !pollId) return;
  gun.get(`t/${thread}/polls`).get(pollId).put(null);
};

const parsePollOptions = (o) => {
  if (!o || typeof o !== 'object') return [];
  return Object.entries(o)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([, v]) => String(v ?? ''));
};

// Subscribes to the polls with their options and votes.
// Returns [{id, q, options[], by, createdAt, closed, counts[], total, myVote}].
export const usePolls = (thread) => {
  const [polls, setPolls] = React.useState({});

  React.useEffect(() => {
    setPolls({});
    if (!thread) return;
    return liveTree(`t/${thread}/polls`, setPolls);
  }, [thread]);

  const mine = getVoterId();
  return React.useMemo(
    () => Object.entries(polls)
      .filter(([, p]) => p && typeof p === 'object' && p.q) // a deleted poll is null
      .map(([id, p]) => {
        const options = parsePollOptions(p.options);
        const votes = p.votes || {};
        const counts = options.map((_, i) => Object.values(votes).filter((v) => v === i).length);
        return {
          id,
          q: p.q,
          options,
          by: p.by || null,
          createdAt: p.createdAt || 0,
          closed: !!p.closed,
          counts,
          total: counts.reduce((a, b) => a + b, 0),
          myVote: votes[mine],
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt),
    [polls, mine]
  );
};

// The followed questions whose answer this browser has already announced, per
// room. Status loads again on every visit; without this an old answer would
// notify each time.
export const announcedAnswers = (thread) => {
  const name = `rg_announced_${thread}`;
  const read = () => {
    try {
      const keys = JSON.parse(window.localStorage.getItem(name));
      return Array.isArray(keys) ? keys : [];
    } catch {
      return [];
    }
  };
  return {
    has: (key) => read().includes(key),
    set: (key, announced) => {
      const rest = read().filter((k) => k !== key);
      try {
        window.localStorage.setItem(name, JSON.stringify(announced ? [...rest, key] : rest));
      } catch {
        /* storage blocked or full: it may notify again on the next visit */
      }
    },
  };
};

// Follow a question: localStorage-backed set of post keys per room. The
// PostList watches followed questions and pings when one gets answered.
export const useFollowedQuestions = (thread) => {
  const read = React.useCallback(() => {
    if (!thread || typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(`rg_follows_${thread}`);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }, [thread]);

  const [followed, setFollowed] = React.useState(read);

  // reload when switching rooms
  React.useEffect(() => {
    setFollowed(read());
  }, [thread, read]);

  const persist = (next) => {
    setFollowed(next);
    try {
      if (thread && typeof window !== 'undefined') {
        window.localStorage.setItem(`rg_follows_${thread}`, JSON.stringify(next));
      }
    } catch {
      /* ignore */
    }
  };

  const toggleFollow = (key) => {
    persist(
      followed.includes(key)
        ? followed.filter((k) => k !== key)
        : [...followed, key]
    );
  };
  const isFollowed = (key) => followed.includes(key);
  // drop follows whose questions no longer exist (deleted by host)
  const pruneFollows = (liveKeys) => {
    const live = new Set(liveKeys);
    const next = followed.filter((k) => live.has(k));
    if (next.length !== followed.length) persist(next);
  };

  return { followed, toggleFollow, isFollowed, pruneFollows };
};
