import assert from 'node:assert';
import { unblend } from '../js/unblend.js';

// random base + random line pixel composited "over": splitting then restacking must give the composite back
const over = (b, l) => {
  const al = l[3] / 255, ab = b[3] / 255, a = al + ab * (1 - al);
  return [...[0, 1, 2].map((c) => (a ? (l[c] * al + b[c] * ab * (1 - al)) / a : 0)), a * 255];
};
let worst = 0;
for (let n = 0; n < 20000; n++) {
  const r = () => Math.floor(Math.random() * 256);
  const base = new Uint8ClampedArray([r(), r(), r(), n % 3 ? 255 : r()]);
  const full = new Uint8ClampedArray(over(base, [r(), r(), r(), r()]));
  const got = over(base, unblend(base, full));
  for (let c = 0; c < 4; c++) {
    const pm = (p) => (c < 3 ? (p[c] * p[3]) / 255 : p[3]);
    worst = Math.max(worst, Math.abs(pm(got) - pm(full)));
  }
}
assert(worst <= 3, `restack error ${worst}`);
assert.deepEqual([...unblend(new Uint8ClampedArray([9, 9, 9, 255]), new Uint8ClampedArray([9, 9, 9, 255]))], [0, 0, 0, 0]);
console.log('unblend ok, worst error', worst.toFixed(2));
