import gun from './gun';

// A Gun `.on()` is shallow: a nested node arrives as a link, {'#': soul}.
const linkOf = (key, value) => (value && typeof value === 'object' ? value['#'] : undefined);

// Subscribes to a node and to the nodes it links to, `depth` levels down, and
// calls back with a fresh plain object on every change. A linked node is left
// out until it has loaded. `link(key, value)` may name the soul of a child the
// stored value does not link to. Returns the unsubscribe function.
//
// `depth` is a bound, not a hint: anyone can write a link cycle to the graph.
// It never calls `.off()` on the node, which would silence every other
// listener of that node in the app.
export const liveTree = (soul, onChange, { depth = 2, link = linkOf } = {}) => {
  const children = new Map(); // key -> { soul, value, stop }
  let own = {};
  let stopped = false;
  let off = () => {};

  const emit = () => {
    const out = { ...own };
    children.forEach((child, key) => { if (child.value) out[key] = child.value; });
    onChange(out);
  };
  const drop = (key) => {
    children.get(key)?.stop();
    children.delete(key);
  };

  gun.get(soul).on((data, _key, _msg, event) => {
    off = () => event.off();
    if (stopped) { off(); return; }
    own = {};
    Object.entries(data || {}).forEach(([key, value]) => {
      if (key === '_') return;
      const target = link(key, value);
      if (!target) {
        drop(key);
        own[key] = value;
      } else if (depth > 0 && children.get(key)?.soul !== target) {
        drop(key);
        const child = { soul: target, value: null, stop: () => {} };
        children.set(key, child);
        child.stop = liveTree(target, (value) => {
          child.value = value;
          emit();
        }, { depth: depth - 1 });
      }
    });
    emit();
  });

  return () => {
    stopped = true;
    off();
    children.forEach((child) => child.stop());
    children.clear();
  };
};
