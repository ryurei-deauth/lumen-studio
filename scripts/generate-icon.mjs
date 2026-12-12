import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 1024;

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePngRGBA(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function main() {
  const rgba = Buffer.alloc(SIZE * SIZE * 4);
  const half = SIZE * 0.5;
  const corner = SIZE * 0.22;
  const boxHalf = SIZE * 0.44;

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = Math.abs(x - half) - (boxHalf - corner);
      const dy = Math.abs(y - half) - (boxHalf - corner);
      const sdf = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - corner;
      const alpha = clamp(0.5 - sdf * 0.5, 0, 1);

      const idx = (y * SIZE + x) * 4;
      if (alpha <= 0) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      const nx = (x - half) / boxHalf;
      const ny = (y - half) / boxHalf;
      const dist = Math.hypot(nx, ny);

      // Dark studio gradient
      let r = 18 + (1 - ny) * 8;
      let g = 20 + (1 - ny) * 9;
      let b = 26 + (1 - ny) * 12;

      // Warm amber + cyan studio light glow
      const warmDist = Math.hypot(nx + 0.22, ny + 0.20);
      const coolDist = Math.hypot(nx - 0.25, ny - 0.22);
      const warmGlow = Math.exp(-warmDist * warmDist * 5.2);
      const coolGlow = Math.exp(-coolDist * coolDist * 5.5);

      r += warmGlow * 230 + coolGlow * 40;
      g += warmGlow * 145 + coolGlow * 185;
      b += warmGlow * 65 + coolGlow * 235;

      // Crisp inner aperture ring
      const ring = Math.exp(-Math.pow((dist - 0.42) / 0.04, 2));
      r += ring * 210;
      g += ring * 220;
      b += ring * 235;

      // Center core
      const core = Math.exp(-dist * dist * 35);
      r += core * 240;
      g += core * 225;
      b += core * 195;

      rgba[idx] = clamp(Math.round(r), 0, 255);
      rgba[idx + 1] = clamp(Math.round(g), 0, 255);
      rgba[idx + 2] = clamp(Math.round(b), 0, 255);
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }

  const outPath = path.resolve('src-tauri/app-icon.png');
  fs.writeFileSync(outPath, encodePngRGBA(SIZE, SIZE, rgba));
  console.log('Generated src-tauri/app-icon.png');
}

main();
