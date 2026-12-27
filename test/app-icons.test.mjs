// Failing-if-broken test for the installable app icons: launchers cut them into a circle, so the
// Q (tail included) must stay inside that circle, on black to the edge.
// Run: npm run test:icons
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildIcon, decodePng, ICONS, readSource } from "../scripts/app-icons.mjs";

const pub = (f) => new URL(`../public/${f}`, import.meta.url);
const manifest = JSON.parse(readFileSync(pub("site.webmanifest"), "utf8"));
// Farthest the mark may reach from the centre, as a share of the width: the inscribed circle less
// 4% padding, or the W3C maskable safe zone.
const LIMIT = { any: 0.46, maskable: 0.4 };

function measure({ width: w, height: h, rgb }) {
  let reach = 0, border = 0, x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 3, v = Math.max(rgb[o], rgb[o + 1], rgb[o + 2]);
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = Math.max(border, v);
    if (v <= 24) continue;
    reach = Math.max(reach, Math.hypot(x - (w - 1) / 2, y - (h - 1) / 2) / w);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { reach, border, cover: Math.max((x1 - x0 + 1) / w, (y1 - y0 + 1) / h) };
}

test("every manifest icon and the touch icon is covered here", () => {
  const listed = manifest.icons.map((i) => i.src.slice(1)).concat("apple-touch-icon.png");
  assert.deepEqual(ICONS.map((i) => i.file).sort(), listed.sort());
  for (const m of manifest.icons)
    assert.equal(ICONS.find((i) => `/${i.file}` === m.src).kind, m.purpose || "any", m.src);
});

for (const icon of ICONS) {
  const img = decodePng(readFileSync(pub(icon.file)));

  test(`${icon.file}: a circle crop never cuts the Q`, () => {
    const m = measure(img);
    assert.equal(img.width, icon.size);
    assert.equal(img.height, icon.size);
    assert.ok(m.reach <= LIMIT[icon.kind], `mark reaches ${m.reach.toFixed(3)}, limit ${LIMIT[icon.kind]}`);
    assert.ok(m.border <= 8, `edge is not black (${m.border})`);
    assert.ok(m.cover >= 0.55 && m.cover <= 0.75, `mark covers ${m.cover.toFixed(2)}, want about 0.66`);
  });

  test(`${icon.file}: is what scripts/app-icons.mjs builds`, () => {
    assert.ok(Buffer.from(img.rgb).equals(Buffer.from(buildIcon(readSource(), icon).rgb)), "run: npm run icons");
  });
}
