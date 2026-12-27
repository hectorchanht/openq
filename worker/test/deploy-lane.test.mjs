// The surface-paths watchdog reads any check whose name matches `deploySignal`
// (agent-board tools/surface-paths/registry.json) as a deploy of this repo. Only
// a run that deploys may carry such a name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const DEPLOY_SIGNAL = /cloudflare pages|workers builds|vercel|netlify|deploy|pages build/i;
const yml = readFileSync(new URL('../../.github/workflows/deploy-worker.yml', import.meta.url), 'utf8');

// The check name GitHub shows: the job's `name:`, else its id. The expression
// uses only ==, && and ||, which mean the same in JavaScript.
function checkName(mode) {
  const [, id, body] = yml.match(/^jobs:\n  ([\w-]+):\n([\s\S]*)$/m);
  const name = body.match(/^    name: (.+)$/m)?.[1];
  if (!name) return id;
  const expr = name.match(/^\$\{\{(.+)\}\}$/)?.[1];
  return expr ? new Function('inputs', `return ${expr}`)({ mode }) : name;
}

test('a read-only check run does not report as a deploy', () => {
  assert.doesNotMatch(checkName('check'), DEPLOY_SIGNAL);
});

test('a real deploy, by hand or on push, reports as a deploy', () => {
  assert.match(checkName('deploy'), DEPLOY_SIGNAL);
  assert.match(checkName(undefined), DEPLOY_SIGNAL);
});
