// Drift guard: what the docs, the CI and the config claim is what the code does.
// Known drift is a todo test (red without failing the run) or a listed
// exception; when one is fixed, drop the todo / the exception with it.
// Run: node --test test/repo-drift.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const READMES = ["README.md", "README.en.md"];
const pkg = JSON.parse(read("package.json"));
const source = readdirSync(root + "src", { recursive: true })
  .filter((f) => /\.jsx?$/.test(f))
  .map((f) => read(`src/${f}`))
  .join("\n");

// Every `run:` text of the two gating workflows, with `npm test` and `npm run x` expanded.
const gates = ["ci", "deploy"]
  .map((w) => read(`.github/workflows/${w}.yml`))
  .join("\n")
  .replace(/^\s*#.*$/gm, "")
  .replace(/npm test\b/g, "npm run test")
  .replace(/npm run ([\w:-]+)/g, (all, name) => `${all} ${pkg.scripts[name] ?? ""}`);

const runs = (f) => gates.includes(`test/${f}`) || (f.endsWith(".test.mjs") && gates.includes("node --test --test-concurrency=1 'test/*.test.mjs'"));

// Tests no gate runs yet. Only ever shorten this list.
const NOT_IN_CI = [
  "header-scroll.py",
  "room-interactions.py", // red on the current app
  "url-nav.py", // writes to the live relay
];

test("every test file runs in ci.yml or deploy.yml, or is a listed exception", () => {
  const files = readdirSync(root + "test").filter(
    (f) => /\.(test\.mjs|py)$/.test(f) && !["serve-static.py", "room_page.py"].includes(f)
  );
  assert.deepEqual(files.filter((f) => !runs(f)).sort(), NOT_IN_CI);
});

test("every npm script and repo file the READMEs name exists", () => {
  for (const doc of READMES) {
    const text = read(doc);
    for (const [, name] of text.matchAll(/npm run ([\w:-]+)/g)) {
      assert.ok(pkg.scripts[name], `${doc}: npm run ${name}`);
    }
    for (const [, path] of text.matchAll(/`((?:src|test|scripts|functions|\.github)\/[\w./-]+\.\w+)`/g)) {
      assert.ok(existsSync(root + path), `${doc}: ${path}`);
    }
  }
});

test("both READMEs document the same graph nodes, files and settings", () => {
  const facts = (doc) =>
    [...new Set(read(doc).match(/\b(?:t\/<thread>\/[\w/<>]+|meta\.\w+|NEXT_PUBLIC_\w+|[\w./-]+\.(?:mjs|py|yml))/g))].sort();
  assert.deepEqual(facts(READMES[0]), facts(READMES[1]));
});

test("no `next start` script beside a static export", { todo: "known drift" }, () => {
  assert.match(read("next.config.js"), /output: 'export'/);
  assert.doesNotMatch(pkg.scripts.start ?? "", /next start/);
});

test("every file in public/ is a reserved queue name", { todo: "known drift" }, async () => {
  const { isReservedSegment } = await import("../src/libs/url.js");
  assert.deepEqual(readdirSync(root + "public").filter((f) => !isReservedSegment(f)), []);
});

test("the READMEs name the real Thought Heap storage key", { todo: "known drift" }, () => {
  const [, key] = read("src/libs/heap.js").match(/HEAP_KEY = '([^']+)'/);
  for (const doc of READMES) assert.ok(read(doc).includes(`\`${key}\``), `${doc}: ${key}`);
});

test("the READMEs claim Gun SEA only while the app imports it", { todo: "known drift" }, () => {
  const used = /^import .*gun\/sea/m.test(source);
  for (const doc of READMES) assert.equal(/\+ SEA/.test(read(doc)), used, doc);
});

test(".env.example lists every NEXT_PUBLIC_ setting the app reads", { todo: "known drift" }, () => {
  const names = new Set(source.match(/(?<=process\.env\.)NEXT_PUBLIC_\w+/g));
  const example = read(".env.example");
  assert.deepEqual([...names].filter((n) => !example.includes(n)), []);
});
