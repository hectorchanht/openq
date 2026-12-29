// Lets node:test import the app's own modules: Next resolves extensionless
// relative imports, plain Node does not. `stubs` replaces a module by the
// specifier it is imported with, e.g. { "./gun": "data:text/javascript,…" }.
// gun.js must always be stubbed: the real one dials the production relay.
import { registerHooks } from "node:module";

export function loadAppModules(stubs = {}) {
  registerHooks({
    resolve(specifier, context, next) {
      if (stubs[specifier]) return { url: stubs[specifier], shortCircuit: true };
      const fromApp = context.parentURL?.includes("/src/");
      if (fromApp && /^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier)) return next(`${specifier}.js`, context);
      return next(specifier, context);
    },
  });
}

export const memoryStorage = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
};
