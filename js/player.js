import * as THREE from 'three';

const PX = 1 / 16;
const TEX = 64;

/* ---------- skin canvas helpers ---------- */

function noisy(hex, amt, rnd) {
  const n = parseInt(hex.slice(1), 16);
  const k = 1 + (rnd() - 0.5) * amt;
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Procedural default skin (pink suit, shades) so the app works with no upload. */
export function makeDefaultSkin() {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d');
  const rnd = mulberry(7);
  const px = (x, y, col, amt = 0.08) => { g.fillStyle = noisy(col, amt, rnd); g.fillRect(x, y, 1, 1); };
  const rect = (x, y, w, h, col, amt) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, col, amt); };
  // box faces: [top,bottom,right,front,left,back] rects for origin (u,v) size (w,h,d)
  const faces = (u, v, w, h, d) => ({
    top: [u + d, v, w, d], bottom: [u + d + w, v, w, d],
    right: [u, v + d, d, h], front: [u + d, v + d, w, h],
    left: [u + d + w, v + d, d, h], back: [u + 2 * d + w, v + d, w, h],
  });
  const fill = (f, col) => rect(f[0], f[1], f[2], f[3], col);

  const SKIN = '#d9a07a', HAIR = '#ff3c8e', HAIR2 = '#22e6e0', SUIT = '#ec2b86', SUIT2 = '#c41f6c', SHOE = '#1d2236', SHIRT = '#f3ece1';

  // head
  let f = faces(0, 8 - 8, 8, 8, 8);
  Object.values(f).forEach((r) => fill(r, SKIN));
  fill(f.top, HAIR);
  [f.right, f.left, f.back, f.front].forEach((r) => { rect(r[0], r[1], r[2], 3, HAIR); });
  rect(f.back[0], f.back[1], 8, 6, HAIR);
  for (let i = 0; i < 6; i++) px(f.top[0] + ((i * 5) % 8), f.top[1] + ((i * 3) % 8), HAIR2, 0.1);
  for (let i = 0; i < 8; i += 2) px(f.front[0] + i, f.front[1] + 2, HAIR2, 0.05);
  // face
  px(f.front[0] + 2, f.front[1] + 4, '#ffffff'); px(f.front[0] + 5, f.front[1] + 4, '#ffffff');
  px(f.front[0] + 3, f.front[1] + 4, '#3b2a6b'); px(f.front[0] + 4, f.front[1] + 4, '#3b2a6b');
  rect(f.front[0] + 3, f.front[1] + 6, 2, 1, '#9a4f3b');

  // body
  f = faces(16, 16, 8, 12, 4);
  Object.values(f).forEach((r) => fill(r, SUIT));
  rect(f.front[0] + 3, f.front[1], 2, 8, SHIRT);
  rect(f.front[0] + 3, f.front[1] + 1, 2, 1, '#e8142b'); rect(f.front[0] + 3, f.front[1] + 2, 1, 4, '#e8142b');
  rect(f.front[0], f.front[1] + 10, 8, 2, SUIT2);
  fill(f.top, SUIT2); fill(f.bottom, SUIT2);

  // arms (right then left), classic 4 wide
  [[40, 16], [32, 48]].forEach(([u, v]) => {
    const a = faces(u, v, 4, 12, 4);
    Object.values(a).forEach((r) => fill(r, SUIT));
    [a.right, a.front, a.left, a.back].forEach((r) => rect(r[0], r[1] + 9, r[2], 3, SKIN));
    fill(a.top, SUIT2); fill(a.bottom, SKIN);
  });
  // legs
  [[0, 16], [16, 48]].forEach(([u, v]) => {
    const l = faces(u, v, 4, 12, 4);
    Object.values(l).forEach((r) => fill(r, SUIT));
    [l.right, l.front, l.left, l.back].forEach((r) => rect(r[0], r[1] + 10, r[2], 2, SHOE));
    fill(l.top, SUIT2); fill(l.bottom, SHOE);
  });
  // overlay: sunglasses on head layer (hat front at 40,8)
  const hat = faces(32, 0, 8, 8, 8);
  rect(hat.front[0], hat.front[1] + 3, 8, 2, '#0e1020', 0.03);
  rect(hat.right[0] + 7, hat.right[1] + 3, 1, 2, '#0e1020', 0.03);
  rect(hat.left[0], hat.left[1] + 3, 1, 2, '#0e1020', 0.03);
  px(hat.front[0] + 1, hat.front[1] + 3, '#3a4a78'); px(hat.front[0] + 5, hat.front[1] + 3, '#3a4a78');
  return c;
}

/** Normalise any image to a square canvas (64*k px; HD skins keep their resolution, legacy 64x32 is upgraded). */
export function normaliseSkin(img) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const k = Math.max(1, Math.round(w / 64));
  const S = 64 * k;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = false;
  if (h * 2 === w) {
    g.drawImage(img, 0, 0, w, h, 0, 0, S, S / 2);
    const flipRect = (sx, sy, rw, rh, dx, dy) => {
      g.save(); g.translate((dx + rw) * k, dy * k); g.scale(-1, 1);
      g.drawImage(c, sx * k, sy * k, rw * k, rh * k, 0, 0, rw * k, rh * k); g.restore();
    };
    const mirrorLimb = (u, v, du, dv) => {
      flipRect(u + 4, v, 4, 4, du + 4, dv);
      flipRect(u + 8, v, 4, 4, du + 8, dv);
      flipRect(u, v + 4, 4, 12, du + 8, dv + 4);
      flipRect(u + 4, v + 4, 4, 12, du + 4, dv + 4);
      flipRect(u + 8, v + 4, 4, 12, du, dv + 4);
      flipRect(u + 12, v + 4, 4, 12, du + 12, dv + 4);
    };
    mirrorLimb(0, 16, 16, 48);
    mirrorLimb(40, 16, 32, 48);
  } else {
    g.drawImage(img, 0, 0, w, h, 0, 0, S, S);
  }
  return c;
}

export function detectSlim(canvas) {
  const k = canvas.width / 64;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const a1 = g.getImageData(Math.floor(47.5 * k), Math.floor(20 * k), 1, 1).data[3];
  const a2 = g.getImageData(Math.floor(39.5 * k), Math.floor(52 * k), 1, 1).data[3];
  return a1 === 0 && a2 === 0;
}

/* ---------- geometry ---------- */

// corners listed bl, br, tr, tl as seen from outside
const FACES = [
  { n: [0, 0, 1], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], r: 'front' },
  { n: [0, 0, -1], c: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], r: 'back' },
  { n: [-1, 0, 0], c: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], r: 'right' },
  { n: [1, 0, 0], c: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], r: 'left' },
  { n: [0, 1, 0], c: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], r: 'top' },
  { n: [0, -1, 0], c: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], r: 'bottom' },
];

function boxGeometry(size, uv, inflate) {
  const [w, h, d] = size;
  const [u, v] = uv;
  const rects = {
    top: [u + d, v, w, d], bottom: [u + d + w, v, w, d],
    right: [u, v + d, d, h], front: [u + d, v + d, w, h],
    left: [u + d + w, v + d, d, h], back: [u + 2 * d + w, v + d, w, h],
  };
  const hx = (w / 2 + inflate) * PX, hy = (h / 2 + inflate) * PX, hz = (d / 2 + inflate) * PX;
  const pos = [], nor = [], uvs = [], idx = [], fuv = [];
  FACES.forEach((f, fi) => {
    const [rx, ry, rw, rh] = rects[f.r];
    const quad = [[rx, ry + rh], [rx + rw, ry + rh], [rx + rw, ry], [rx, ry]];
    f.c.forEach((c, i) => {
      pos.push(c[0] * hx, c[1] * hy, c[2] * hz);
      nor.push(...f.n);
      uvs.push(quad[i][0] / TEX, 1 - quad[i][1] / TEX);
      fuv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
    });
    const o = fi * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('faceUv', new THREE.Float32BufferAttribute(fuv, 2));
  geo.setIndex(idx);
  return geo;
}

/* ---------- rig ---------- */

export const PART_IDS = { head: 1, body: 2, armR: 3, armL: 4, legR: 5, legL: 6 };

function defs(slim) {
  const aw = slim ? 3 : 4;
  return {
    body: { size: [8, 12, 4], pivot: [0, 12, 0], off: [0, 6, 0], uv: [16, 16], uvO: [16, 32], inf: 0.25, parent: 'root' },
    head: { size: [8, 8, 8], pivot: [0, 12, 0], off: [0, 4, 0], uv: [0, 0], uvO: [32, 0], inf: 0.5, parent: 'body' },
    armR: { size: [aw, 12, 4], pivot: [-(4 + aw / 2), 10, 0], off: [0, -4, 0], uv: [40, 16], uvO: [40, 32], inf: 0.25, parent: 'body' },
    armL: { size: [aw, 12, 4], pivot: [4 + aw / 2, 10, 0], off: [0, -4, 0], uv: [32, 48], uvO: [48, 48], inf: 0.25, parent: 'body' },
    legR: { size: [4, 12, 4], pivot: [-2, 12, 0], off: [0, -6, 0], uv: [0, 16], uvO: [0, 32], inf: 0.25, parent: 'root' },
    legL: { size: [4, 12, 4], pivot: [2, 12, 0], off: [0, -6, 0], uv: [16, 48], uvO: [0, 48], inf: 0.25, parent: 'root' },
  };
}

export class Player {
  /**
   * @param {(overlay:boolean,id:number)=>THREE.Material} matFactory lit material factory
   * @param {(id:number)=>THREE.Material} idMatFactory id-pass material factory
   */
  constructor(matFactory, idMatFactory) {
    this.matFactory = matFactory;
    this.idMatFactory = idMatFactory;
    this.root = new THREE.Group();
    this.parts = {};
    this.meshes = [];
    this.slim = false;
    this.custom = false;
    this.build(false);
  }

  /** replace the Steve rig with a parsed .bbmodel (geometry + textures only, no parts / animation) */
  setCustom(parsed) {
    this.clear();
    this.custom = true;
    this.parts = {};
    parsed.items.forEach(({ mesh, tex, double, id }) => {
      const opts = { map: tex, double };
      mesh.userData.litMat = this.matFactory(true, id, opts);
      mesh.userData.idMat = this.idMatFactory(true, id, opts);
      mesh.material = mesh.userData.litMat;
      this.meshes.push(mesh);
    });
    this.root.add(parsed.root);
    this.customObj = parsed;
  }

  clearCustom() { if (this.custom) this.build(this.slim); }

  clear() {
    this.meshes.forEach((m) => { m.geometry.dispose(); });
    if (this.customObj) {
      this.customObj.textures.forEach((t) => t.dispose());
      this.customObj = null;
    }
    while (this.root.children.length) this.root.remove(this.root.children[0]);
    this.meshes = [];
    this.custom = false;
  }

  build(slim) {
    this.slim = slim;
    this.clear();
    const D = defs(slim);
    const order = ['body', 'head', 'armR', 'armL', 'legR', 'legL'];
    order.forEach((name) => {
      const d = D[name];
      const g = new THREE.Group();
      g.position.set(d.pivot[0] * PX, d.pivot[1] * PX, d.pivot[2] * PX);
      g.userData.pivot = [d.pivot[0] * PX, d.pivot[1] * PX, d.pivot[2] * PX];
      const id = PART_IDS[name];
      [false, true].forEach((overlay) => {
        const geo = boxGeometry(d.size, overlay ? d.uvO : d.uv, overlay ? d.inf : 0);
        const mesh = new THREE.Mesh(geo, this.matFactory(overlay, id));
        mesh.position.set(d.off[0] * PX, d.off[1] * PX, d.off[2] * PX);
        mesh.layers.set(overlay ? 1 : 0);
        mesh.frustumCulled = false;
        mesh.userData.litMat = mesh.material;
        mesh.userData.idMat = this.idMatFactory(overlay, id);
        g.add(mesh);
        this.meshes.push(mesh);
      });
      this.parts[name] = g;
      (d.parent === 'root' ? this.root : this.parts[d.parent]).add(g);
    });
  }

  setSlim(slim) { if (this.custom) { this.slim = slim; return; } if (slim !== this.slim) this.build(slim); }

  /** pose: {head:[x,y,z]deg, ...}; xform: {rotX,rotY,rotZ,posY}; offs: {head:[x,y,z] local units, ...} (part move) */
  applyPose(pose, xform, offs = {}) {
    const r = THREE.MathUtils.degToRad;
    Object.keys(this.parts).forEach((k) => {
      const p = pose[k] || [0, 0, 0];
      this.parts[k].rotation.set(r(p[0]), r(p[1]), r(p[2]), 'YXZ');
      const pv = this.parts[k].userData.pivot, o = offs[k] || [0, 0, 0];
      this.parts[k].position.set(pv[0] + o[0], pv[1] + o[1], pv[2] + o[2]);
    });
    this.root.rotation.set(r(xform.rotX), r(xform.rotY), r(xform.rotZ), 'YXZ');
    this.root.position.set(xform.posX || 0, xform.posY, xform.posZ || 0);
  }
}

export const POSES = {
  Idle: { head: [0, 0, 0], body: [0, 0, 0], armR: [0, 0, 4], armL: [0, 0, -4], legR: [0, 0, 0], legL: [0, 0, 0] },
  Hero: { head: [-6, 18, 0], body: [0, -10, 0], armR: [-20, 0, 70], armL: [0, 0, -12], legR: [6, 0, 8], legL: [-8, 0, -10] },
  Walk: { head: [0, -8, 0], body: [0, 8, 0], armR: [38, 0, 4], armL: [-38, 0, -4], legR: [-32, 0, 0], legL: [32, 0, 0] },
  Wave: { head: [0, 14, 4], body: [0, 0, 0], armR: [0, 0, 150], armL: [0, 0, -6], legR: [0, 0, 3], legL: [0, 0, -3] },
  Cool: { head: [8, -20, 6], body: [0, 12, 0], armR: [-80, 0, 16], armL: [-70, 0, -18], legR: [0, 0, 5], legL: [0, 0, -9] },
  Run: { head: [8, 0, 0], body: [18, 0, 0], armR: [-70, 0, 0], armL: [70, 0, 0], legR: [60, 0, 0], legL: [-45, 0, 0] },
};
