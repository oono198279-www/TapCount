import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

function roundedRectDistance(x, y, halfSize, radius) {
  const qx = Math.abs(x) - (halfSize - radius);
  const qy = Math.abs(y) - (halfSize - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function colorAt(x, y, size) {
  const center = size / 2;
  const dx = x - center, dy = y - center;
  const distance = Math.hypot(dx, dy);
  const scale = size / 512;
  if (roundedRectDistance(dx, dy, center, 112 * scale) > 0) return [0, 0, 0, 0];
  let color = [11, 13, 15, 255];
  if (distance < 165 * scale) color = [255, 59, 36, 255];
  if (distance < 135 * scale) color = [28, 32, 35, 255];
  if (distance < 69 * scale) color = [255, 59, 36, 255];
  if (distance < 25 * scale) color = [11, 13, 15, 255];
  const bars = [
    Math.abs(dx) < 11 * scale && Math.abs(dy) > 143 * scale && Math.abs(dy) < 200 * scale,
    Math.abs(dy) < 11 * scale && Math.abs(dx) > 143 * scale && Math.abs(dx) < 200 * scale,
  ];
  if (bars.some(Boolean)) color = [245, 247, 248, 255];
  return color;
}

function createPng(size) {
  const scale = 3;
  const highSize = size * scale;
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    rows[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const total = [0, 0, 0, 0];
      for (let sy = 0; sy < scale; sy += 1) for (let sx = 0; sx < scale; sx += 1) {
        const sample = colorAt(x * scale + sx + .5, y * scale + sy + .5, highSize);
        for (let channel = 0; channel < 4; channel += 1) total[channel] += sample[channel];
      }
      const offset = row + 1 + x * 4;
      for (let channel = 0; channel < 4; channel += 1) rows[offset + channel] = Math.round(total[channel] / (scale * scale));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL("../icons/", import.meta.url), { recursive: true });
for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]]) {
  writeFileSync(new URL(`../icons/${name}`, import.meta.url), createPng(size));
}
