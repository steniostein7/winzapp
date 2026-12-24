// Gera build/icon.png e build/icon.ico sem dependencias (so Node).
// Balao de conversa generico verde; nao usa logotipo de terceiros.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const GREEN = [0, 168, 132, 255];
const WHITE = [255, 255, 255, 255];
const CLEAR = [0, 0, 0, 0];

function insideRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.max(x0 + r, Math.min(x, x1 - r));
  const cy = Math.max(y0 + r, Math.min(y, y1 - r));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r || (x >= x0 + r && x <= x1 - r) || (y >= y0 + r && y <= y1 - r);
}
function insideTriangle(x, y, ax, ay, bx, by, cx, cy) {
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  const a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
  const b = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
  const c = 1 - a - b;
  return a >= 0 && b >= 0 && c >= 0;
}
function render(size) {
  const s = size / 512;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const px = x / s, py = y / s;
      let color = CLEAR;
      if (insideRoundedRect(px, py, 56, 64, 456, 384, 96) ||
          insideTriangle(px, py, 120, 360, 104, 456, 232, 384)) color = GREEN;
      for (const cx of [156, 256, 356]) {
        if ((px - cx) ** 2 + (py - 224) ** 2 <= 34 ** 2) color = WHITE;
      }
      raw.set(color, y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  return raw;
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(render(size))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const build = path.join(__dirname, '..', 'build');
fs.mkdirSync(build, { recursive: true });
fs.writeFileSync(path.join(build, 'icon.png'), png(512));
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map(png);
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const o = 6 + i * 16;
  header[o] = size === 256 ? 0 : size;
  header[o + 1] = size === 256 ? 0 : size;
  header.writeUInt16LE(1, o + 4); header.writeUInt16LE(32, o + 6);
  header.writeUInt32LE(images[i].length, o + 8);
  header.writeUInt32LE(offset, o + 12);
  offset += images[i].length;
});
fs.writeFileSync(path.join(build, 'icon.ico'), Buffer.concat([header, ...images]));
console.log('Icones gerados em', build);
