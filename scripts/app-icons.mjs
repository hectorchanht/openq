#!/usr/bin/env node
// Builds the installable app icons from public/logo.png: the Q, smaller, on black to the edge.
// Launchers cut these files into a circle, so the tail needs room that the in-page logo does not.
// Usage: npm run icons   (checked by test/app-icons.test.mjs)
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";

const PUBLIC = new URL("../public/", import.meta.url);

// cover: longest side of the Q as a share of the icon.
export const ICONS = [
  { file: "apple-touch-icon.png", size: 180, kind: "any", cover: 0.7 },
  { file: "icon-192.png", size: 192, kind: "any", cover: 0.7 },
  { file: "icon-512.png", size: 512, kind: "any", cover: 0.7 },
  { file: "icon-maskable-512.png", size: 512, kind: "maskable", cover: 0.6 },
];
// The tail pulls the Q's box centre down and right of its ring. Moving the Q up and left by this
// share of its own size sits it between the two, so the ring still looks centred.
const NUDGE = 0.02;
const INK = 24; // a channel above this is the mark, not the black field

// 8-bit RGB, non-interlaced: the only kind of PNG these files use.
export function decodePng(buf) {
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  if (buf[24] !== 8 || buf[25] !== 2 || buf[28] !== 0) throw new Error("expected an 8-bit RGB, non-interlaced PNG");
  const idat = [];
  for (let o = 8; o < buf.length; ) {
    const len = buf.readUInt32BE(o);
    if (buf.toString("latin1", o + 4, o + 8) === "IDAT") idat.push(buf.subarray(o + 8, o + 8 + len));
    o += len + 12;
  }
  const raw = inflateSync(Buffer.concat(idat)), row = width * 3, rgb = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const at = y * row + i;
      const a = i >= 3 ? rgb[at - 3] : 0, b = y ? rgb[at - row] : 0, c = i >= 3 && y ? rgb[at - row - 3] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      rgb[at] = raw[y * (row + 1) + 1 + i] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return { width, height, rgb };
}

export function encodePng({ width, height, rgb }) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const row = width * 3, raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (row + 1)] = y ? 2 : 0; // filter "up"
    for (let i = 0; i < row; i++) raw[y * (row + 1) + 1 + i] = rgb[y * row + i] - (y ? rgb[(y - 1) * row + i] : 0);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

export const readSource = () => decodePng(readFileSync(new URL("logo.png", PUBLIC)));

function markBox({ width, height, rgb }) {
  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 3;
    if (Math.max(rgb[o], rgb[o + 1], rgb[o + 2]) <= INK) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2, side: Math.max(x1 - x0, y1 - y0) + 1 };
}

export function buildIcon(src, { size, cover }) {
  const box = markBox(src), scale = box.side / (size * cover); // source pixels per icon pixel
  const cx = box.cx + NUDGE * box.side, cy = box.cy + NUDGE * box.side; // lands on the icon's centre
  const sample = (x, y, k) => {
    const fx = Math.floor(x), fy = Math.floor(y), tx = x - fx, ty = y - fy;
    const px = (i, j) => (i < 0 || j < 0 || i >= src.width || j >= src.height ? 0 : src.rgb[(j * src.width + i) * 3 + k]);
    return (px(fx, fy) * (1 - tx) + px(fx + 1, fy) * tx) * (1 - ty) + (px(fx, fy + 1) * (1 - tx) + px(fx + 1, fy + 1) * tx) * ty;
  };
  const n = Math.ceil(scale) * 2; // n x n samples per icon pixel keep the edges smooth
  const rgb = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let k = 0; k < 3; k++) {
    let sum = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++)
      sum += sample(cx + (x + (i + 0.5) / n - size / 2) * scale - 0.5, cy + (y + (j + 0.5) / n - size / 2) * scale - 0.5, k);
    rgb[(y * size + x) * 3 + k] = Math.round(sum / (n * n));
  }
  return { width: size, height: size, rgb };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const src = readSource();
  for (const icon of ICONS) {
    writeFileSync(new URL(icon.file, PUBLIC), encodePng(buildIcon(src, icon)));
    console.log(`public/${icon.file}  ${icon.size}px  Q covers ${icon.cover * 100}%`);
  }
}
