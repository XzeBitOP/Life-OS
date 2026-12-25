import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function png(size, paint) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = paint(x, y, size);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function paint(x, y, size) {
  const nx = x / size;
  const ny = y / size;
  const edge = nx < 0.08 || ny < 0.08 || nx > 0.92 || ny > 0.92;
  const bracket =
    (nx > 0.14 && nx < 0.28 && ny > 0.14 && ny < 0.18) ||
    (ny > 0.14 && ny < 0.28 && nx > 0.14 && nx < 0.18) ||
    (nx > 0.72 && nx < 0.86 && ny > 0.82 && ny < 0.86) ||
    (ny > 0.72 && ny < 0.86 && nx > 0.82 && nx < 0.86);
  const diamond = Math.abs(nx - 0.5) + Math.abs(ny - 0.5) < 0.18;
  const core = Math.abs(nx - 0.5) + Math.abs(ny - 0.5) < 0.08;
  if (edge || bracket) return [111, 231, 255, 255];
  if (core) return [220, 250, 255, 255];
  if (diamond) return [40, 150, 210, 255];
  const grid = x % 16 === 0 || y % 16 === 0;
  return grid ? [8, 22, 40, 255] : [3, 8, 16, 255];
}

mkdirSync("public/icons", { recursive: true });
for (const size of [180, 192, 512]) {
  const name = size === 180 ? "apple-touch-icon.png" : `icon-${size}.png`;
  writeFileSync(`public/icons/${name}`, png(size, paint));
}
writeFileSync("public/favicon.ico", png(32, paint));
console.log("icons written");
