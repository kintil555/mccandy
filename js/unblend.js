/**
 * Split a render into "base" + "line layer": returns RGBA pixels L such that L over base (normal blending) == full.
 * All buffers are straight (non-premultiplied) RGBA bytes, as returned by getImageData.
 */
export function unblend(base, full, out = new Uint8ClampedArray(full.length)) {
  for (let k = 0; k < full.length; k += 4) {
    const ab = base[k + 3] / 255, af = full[k + 3] / 255;
    let diff = Math.abs(full[k + 3] - base[k + 3]);
    for (let c = 0; c < 3; c++) diff = Math.max(diff, Math.abs(full[k + c] * af - base[k + c] * ab));
    if (diff <= 1.5) { out[k] = out[k + 1] = out[k + 2] = out[k + 3] = 0; continue; }   // render noise, not a line
    // smallest alpha that keeps every premultiplied channel inside [0, alpha]
    let a = ab < 1 ? Math.max(0, (af - ab) / (1 - ab)) : 0;
    for (let c = 0; c < 3; c++) {
      const pb = (base[k + c] / 255) * ab, pf = (full[k + c] / 255) * af;
      const s = 1 / 255;   // one level of slack: 8-bit rounding must not inflate the alpha
      if (pf + s < pb) a = Math.max(a, 1 - (pf + s) / pb);
      else if (pf - s > pb && pb < 1) a = Math.max(a, (pf - s - pb) / (1 - pb));
    }
    a = Math.min(1, a);
    for (let c = 0; c < 3; c++) {
      const pb = (base[k + c] / 255) * ab, pf = (full[k + c] / 255) * af;
      out[k + c] = a > 0 ? ((pf - pb * (1 - a)) / a) * 255 : 0;
    }
    out[k + 3] = a * 255;
  }
  return out;
}
