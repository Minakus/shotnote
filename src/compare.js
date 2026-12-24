// Author: Minakus
// Is the committed picture still what the page looks like?
import { decodePng } from './png.js';

// A pixel counts as changed when one channel moved by more than `threshold` (0-255).
// The picture is stale when more than `tolerance` (a fraction) of the pixels changed.
// Both are 0 unless the caller asks: a browser normally draws a page identically every time on one
// machine, so there is no noise to forgive, and any allowance also hides a digit or a paler colour.
export function compare(oldPng, newPng, { threshold = 0, tolerance = 0 } = {}) {
  let before;
  try {
    before = decodePng(oldPng);
  } catch (error) {
    return { stale: true, identical: false, reason: `cannot read the old image (${error.message})` };
  }
  const after = decodePng(newPng);
  if (before.width !== after.width || before.height !== after.height) {
    const reason = `size changed from ${before.width}x${before.height} to ${after.width}x${after.height}`;
    return { stale: true, identical: false, reason };
  }
  if (before.data.equals(after.data)) return { stale: false, identical: true, reason: 'identical' };
  let changed = 0;
  for (let i = 0; i < before.data.length; i += 4) {
    for (let c = 0; c < 4; c++) {
      if (Math.abs(before.data[i + c] - after.data[i + c]) > threshold) {
        changed++;
        break;
      }
    }
  }
  const ratio = changed / (before.width * before.height);
  return { stale: ratio > tolerance, identical: false, reason: `${changed} pixels changed` };
}
