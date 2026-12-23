// Author: Minakus
// Decode 8-bit, non-interlaced PNG to RGBA with node:zlib. That covers screenshots and optimizers.
import { inflateSync } from 'node:zlib';

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
export const MAX_AREA = 100e6; // larger pictures could never be checked

export function decodePng(buffer) {
  if (buffer.length < 8 || buffer.toString('latin1', 1, 4) !== 'PNG') throw new Error('not a PNG file');
  const chunks = { IDAT: [] };
  for (let at = 8; at + 12 <= buffer.length;) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    const data = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IDAT') chunks.IDAT.push(data);
    else chunks[type] = data;
    at += length + 12;
  }
  if (!chunks.IHDR || !chunks.IEND) throw new Error('the PNG file is cut off');
  const width = chunks.IHDR.readUInt32BE(0);
  const height = chunks.IHDR.readUInt32BE(4);
  const [depth, type, , , interlace] = chunks.IHDR.subarray(8);
  const channels = CHANNELS[type];
  if (depth !== 8 || !channels || interlace) throw new Error('unsupported PNG variant');
  if (width * height > MAX_AREA || !width || !height) throw new Error('unreasonable PNG size');
  const stride = width * channels;
  const size = (stride + 1) * height;
  const raw = inflateSync(Buffer.concat(chunks.IDAT), { maxOutputLength: size });
  if (raw.length !== size) throw new Error('the PNG data is cut off');

  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= channels ? rows[i - channels] : 0;
      const b = y ? rows[i - stride] : 0;
      const c = y && x >= channels ? rows[i - stride - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[i] = raw[y * (stride + 1) + 1 + x] + predictor;
    }
  }

  const data = Buffer.alloc(width * height * 4, 255);
  for (let i = 0; i < width * height; i++) {
    const p = i * channels;
    const out = i * 4;
    if (type === 3) {
      const index = rows[p];
      chunks.PLTE.copy(data, out, index * 3, index * 3 + 3);
      data[out + 3] = chunks.tRNS?.[index] ?? 255;
      continue;
    }
    const gray = type === 0 || type === 4;
    for (let c = 0; c < 3; c++) data[out + c] = rows[p + (gray ? 0 : c)];
    if (type === 4 || type === 6) data[out + 3] = rows[p + channels - 1];
    // tRNS names one colour (16 bit per sample) that is fully transparent.
    else if (chunks.tRNS && [...rows.subarray(p, p + channels)]
      .every((value, c) => value === chunks.tRNS[c * 2 + 1])) data[out + 3] = 0;
  }
  return { width, height, data };
}
