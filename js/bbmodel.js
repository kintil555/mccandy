import * as THREE from 'three';

/* Blockbench .bbmodel -> three.js (geometry + textures only, animations are ignored).
   Built in Blockbench space (px, +X east, north = -Z). The result is fitted to 2 world units
   (player height = 2), centred on X/Z, sitting on y = 0 and turned 180deg so "north" faces the default camera. */

const RAD = Math.PI / 180;
const PER_TEX_UV = ['free', 'image', 'optifine_entity', 'optifine_part'];

// corners bl, br, tr, tl as seen from outside the face (Blockbench space)
const FACES = {
  north: { n: [0, 0, -1], c: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
  south: { n: [0, 0, 1], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  east: { n: [1, 0, 0], c: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  west: { n: [-1, 0, 0], c: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  up: { n: [0, 1, 0], c: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  down: { n: [0, -1, 0], c: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
};
const FUV = [[0, 0], [1, 0], [1, 1], [0, 1]];

const verLt = (v, maj, min) => {
  const [a, b] = String(v || '0').split('.').map((x) => parseInt(x, 10) || 0);
  return a < maj || (a === maj && b < min);
};

/** Blockbench box-UV layout -> [x1,y1,x2,y2] per face */
function boxUV(el) {
  const [u, v] = el.uv_offset || [0, 0];
  const w = Math.floor(Math.abs(el.to[0] - el.from[0]));
  const h = Math.floor(Math.abs(el.to[1] - el.from[1]));
  const d = Math.floor(Math.abs(el.to[2] - el.from[2]));
  const uv = {
    north: [u + d, v + d, u + d + w, v + d + h],
    south: [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h],
    east: [u, v + d, u + d, v + d + h],
    west: [u + d + w, v + d, u + 2 * d + w, v + d + h],
    up: [u + d + w, v + d, u + d, v],
    down: [u + d + 2 * w, v + d, u + d + w, v],
  };
  if (el.mirror_uv) {
    Object.keys(uv).forEach((k) => { const a = uv[k]; uv[k] = [a[2], a[1], a[0], a[3]]; });
    [uv.east, uv.west] = [uv.west, uv.east];
  }
  return uv;
}

/** uv rect + rotation -> per-corner [u,v] for corners bl, br, tr, tl */
function cornerUV(uv, rot) {
  const [x1, y1, x2, y2] = uv;
  const T = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]; // tl, tr, br, bl
  const k = ((((Math.round((rot || 0) / 90)) % 4) + 4) % 4);
  const cw = [3, 2, 1, 0];
  return [0, 1, 2, 3].map((j) => T[(cw[j] - k + 4) % 4]);
}

class Batch {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.fuv = []; this.idx = []; }
  quad(P, N, UV, FUVs) {
    const o = this.pos.length / 3;
    P.forEach((p, i) => { this.pos.push(p[0], p[1], p[2]); this.nor.push(N[0], N[1], N[2]); this.uv.push(UV[i][0], UV[i][1]); this.fuv.push(FUVs[i][0], FUVs[i][1]); });
    for (let i = 1; i < P.length - 1; i++) this.idx.push(o, o + i, o + i + 1);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('faceUv', new THREE.Float32BufferAttribute(this.fuv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

const loadImage = (src) => new Promise((res) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => res(null);
  img.src = src;
});

/**
 * @param {object} json parsed .bbmodel
 * @returns {Promise<{bones:{name:string,grp:THREE.Group}[], root:THREE.Group, items:{mesh:THREE.Mesh, tex:THREE.Texture|null, double:boolean, id:number}[], textures:THREE.Texture[], notes:string[]}>}
 */
export async function parseBbmodel(json) {
  const notes = [];
  const meta = json.meta || {};
  const fmt = meta.model_format || '';
  const perTex = PER_TEX_UV.includes(fmt);
  const res = json.resolution || { width: 16, height: 16 };
  const boxDefault = !!meta.box_uv;

  // textures
  const texDefs = json.textures || [];
  const textures = [];
  const texInfo = [];
  let missing = 0;
  for (const td of texDefs) {
    let tex = null;
    if (td.source) {
      const img = await loadImage(td.source);
      if (img) {
        tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        textures.push(tex);
      }
    }
    if (!tex) missing++;
    texInfo.push({
      tex,
      w: (perTex && td.uv_width) || res.width || 16,
      h: (perTex && td.uv_height) || res.height || 16,
      double: td.render_sides === 'double',
    });
  }
  if (missing) notes.push(`${missing} texture(s) not embedded`);

  const texIndex = (ref) => {
    if (ref === false || ref === null || ref === undefined) return -1;
    if (typeof ref === 'number') return ref;
    const i = texDefs.findIndex((t) => t.uuid === ref || String(t.id) === String(ref));
    return i >= 0 ? i : (Number.isInteger(+ref) ? +ref : -1);
  };

  // tree
  const elements = json.elements || [];
  const byUuid = new Map(elements.map((e) => [e.uuid, e]));
  const groupDefs = new Map((json.groups || []).filter((g) => g && typeof g === 'object').map((g) => [g.uuid, g]));
  const used = new Set();
  const root = new THREE.Group();
  const items = [];
  const bones = [];
  let counter = 0;

  const setRot = (obj, r, negZ) => obj.rotation.set((r[0] || 0) * RAD, (r[1] || 0) * RAD, (negZ ? -1 : 1) * (r[2] || 0) * RAD, 'ZYX');

  function addBatches(obj, batches, double, id) {
    batches.forEach((b, key) => {
      if (!b.idx.length) return;
      const info = key >= 0 ? texInfo[key] : null;
      const mesh = new THREE.Mesh(b.geometry());
      mesh.frustumCulled = false;
      obj.add(mesh);
      items.push({ mesh, tex: info && info.tex ? info.tex : null, double: double || !!(info && info.double), id });
    });
  }

  function addCube(el, po, parent) {
    const o = el.origin || [0, 0, 0];
    const inf = el.inflate || 0;
    const mn = [0, 1, 2].map((i) => Math.min(el.from[i], el.to[i]) - inf);
    const mx = [0, 1, 2].map((i) => Math.max(el.from[i], el.to[i]) + inf);
    const ctr = [0, 1, 2].map((i) => (mn[i] + mx[i]) / 2 - o[i]);
    const hs = [0, 1, 2].map((i) => (mx[i] - mn[i]) / 2);
    const sz = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
    const holder = new THREE.Group();
    holder.position.set(o[0] - po[0], o[1] - po[1], o[2] - po[2]);
    setRot(holder, el.rotation || [0, 0, 0]);
    parent.add(holder);

    const useBox = el.box_uv !== undefined ? el.box_uv : boxDefault;
    const box = useBox ? boxUV(el) : null;
    const batches = new Map();
    const id = Math.min(++counter, 1000);
    Object.keys(FACES).forEach((dir) => {
      const f = (el.faces || {})[dir];
      if (!f || f.texture === false) return;
      let uv = f.uv && f.uv.length === 4 ? f.uv : null;
      if (!uv) {
        if (box) uv = box[dir];
        else {
          const a = dir === 'north' || dir === 'south' ? [sz[0], sz[1]] : dir === 'east' || dir === 'west' ? [sz[2], sz[1]] : [sz[0], sz[2]];
          uv = [0, 0, a[0], a[1]];
        }
      }
      const ti = texIndex(f.texture);
      const info = ti >= 0 ? texInfo[ti] : null;
      const uw = info ? info.w : res.width || 16, uh = info ? info.h : res.height || 16;
      const key = info && info.tex ? ti : -1;
      if (!batches.has(key)) batches.set(key, new Batch());
      const F = FACES[dir];
      const P = F.c.map((c) => [ctr[0] + c[0] * hs[0], ctr[1] + c[1] * hs[1], ctr[2] + c[2] * hs[2]]);
      const UV = cornerUV(uv, f.rotation).map((t) => [t[0] / uw, 1 - t[1] / uh]);
      batches.get(key).quad(P, F.n, UV, FUV);
    });
    addBatches(holder, batches, false, id);
  }

  function addMesh(el, po, parent) {
    const o = el.origin || [0, 0, 0];
    const holder = new THREE.Group();
    holder.position.set(o[0] - po[0], o[1] - po[1], o[2] - po[2]);
    setRot(holder, el.rotation || [0, 0, 0]);
    parent.add(holder);
    const verts = el.vertices || {};
    const batches = new Map();
    const id = Math.min(++counter, 1000);
    Object.values(el.faces || {}).forEach((f) => {
      const ids = (f.vertices || []).filter((k) => verts[k]);
      if (ids.length < 3 || f.texture === false) return;
      const P = ids.map((k) => verts[k]);
      // Newell normal
      const N = [0, 0, 0];
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        N[0] += (a[1] - b[1]) * (a[2] + b[2]);
        N[1] += (a[2] - b[2]) * (a[0] + b[0]);
        N[2] += (a[0] - b[0]) * (a[1] + b[1]);
      }
      const len = Math.hypot(N[0], N[1], N[2]);
      if (len < 1e-9) return;
      N[0] /= len; N[1] /= len; N[2] /= len;
      const ti = texIndex(f.texture);
      const info = ti >= 0 ? texInfo[ti] : null;
      const uw = info ? info.w : res.width || 16, uh = info ? info.h : res.height || 16;
      const key = info && info.tex ? ti : -1;
      const UV = ids.map((k) => { const t = (f.uv || {})[k] || [0, 0]; return [t[0] / uw, 1 - t[1] / uh]; });
      // face-local 0..1 coords: project on the dominant plane
      const ax = [Math.abs(N[0]), Math.abs(N[1]), Math.abs(N[2])];
      const dm = ax.indexOf(Math.max(...ax));
      const [ia, ib] = dm === 0 ? [1, 2] : dm === 1 ? [0, 2] : [0, 1];
      const lo = [Math.min(...P.map((p) => p[ia])), Math.min(...P.map((p) => p[ib]))];
      const hi = [Math.max(...P.map((p) => p[ia])), Math.max(...P.map((p) => p[ib]))];
      const FU = P.map((p) => [(p[ia] - lo[0]) / Math.max(hi[0] - lo[0], 1e-6), (p[ib] - lo[1]) / Math.max(hi[1] - lo[1], 1e-6)]);
      if (!batches.has(key)) batches.set(key, new Batch());
      batches.get(key).quad(P, N, UV, FU);
    });
    addBatches(holder, batches, true, id);
  }

  function addElement(el, po, parent) {
    if (!el || used.has(el.uuid)) return;
    used.add(el.uuid);
    if (el.visibility === false) return;
    if (el.type === 'mesh') addMesh(el, po, parent);
    else if (!el.type || el.type === 'cube') { if (el.from && el.to) addCube(el, po, parent); }
  }

  function build(node, po, parent, depth = 0) {
    if (typeof node === 'string') {
      if (byUuid.has(node)) addElement(byUuid.get(node), po, parent);
      else if (groupDefs.has(node)) build({ uuid: node }, po, parent, depth);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const g = { ...(groupDefs.get(node.uuid) || {}), ...node };
    if (g.visibility === false) return;
    const o = g.origin || [0, 0, 0];
    const grp = new THREE.Group();
    grp.position.set(o[0] - po[0], o[1] - po[1], o[2] - po[2]);
    setRot(grp, g.rotation || [0, 0, 0], verLt(meta.format_version, 3, 2));
    parent.add(grp);
    if (g.name) {
      grp.userData.bone = true;
      bones.push({ name: String(g.name), grp, depth, rest: [grp.rotation.x, grp.rotation.y, grp.rotation.z], restPos: grp.position.clone() });
    }
    (g.children || []).forEach((c) => build(c, o, grp, depth + (g.name ? 1 : 0)));
  }

  (json.outliner || []).forEach((n) => build(n, [0, 0, 0], root));
  elements.forEach((e) => addElement(e, [0, 0, 0], root));

  if (!items.length) throw new Error('No visible geometry in this .bbmodel');

  adoptFaceParts(root, bones);

  // fit: largest side -> 32px (= 2 world units), centred on X/Z, bottom at y = 0, front towards camera
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const k = 2 / Math.max(size.x, size.y, size.z, 1e-6);
  const inner = new THREE.Group();
  inner.add(root);
  root.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  inner.scale.setScalar(k);
  const wrap = new THREE.Group();
  wrap.rotation.y = Math.PI;
  wrap.add(inner);
  wrap.updateMatrixWorld(true);

  return { root: wrap, items, textures, notes, bones };
}

/** Some rigs keep eyes etc. outside the Head group. Re-parent root-level parts lying within the head's
    cubes (1px margin) so they follow the head; world transforms are unchanged. */
function adoptFaceParts(root, bones) {
  const head = bones.find((b) => /^head$/i.test(b.name));
  if (!head) return;
  root.updateMatrixWorld(true);
  // head's own cubes only (holder groups without a bone flag)
  const area = new THREE.Box3();
  head.grp.children.filter((c) => !c.userData.bone).forEach((c) => area.expandByObject(c));
  if (area.isEmpty()) return;
  area.expandByScalar(1);
  [...root.children].forEach((part) => {
    for (let n = head.grp; n; n = n.parent) if (n === part) return;
    const box = new THREE.Box3().setFromObject(part);
    if (box.isEmpty()) box.expandByPoint(part.getWorldPosition(new THREE.Vector3()));
    if (!area.containsBox(box)) return;
    head.grp.attach(part);
    bones.filter((b) => { for (let n = b.grp; n; n = n.parent) if (n === part) return true; return false; }).forEach((b) => {
      b.depth += head.depth + 1;
      b.rest = [b.grp.rotation.x, b.grp.rotation.y, b.grp.rotation.z];
      b.restPos = b.grp.position.clone();
    });
  });
}

export async function loadBbmodelFile(file) {
  const text = await file.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Not a valid .bbmodel (JSON parse failed)'); }
  if (!json || typeof json !== 'object' || (!json.elements && !json.outliner)) throw new Error('Not a Blockbench model');
  const parsed = await parseBbmodel(structuredClone(json));
  parsed.src = json;   // kept so the object can be duplicated
  return parsed;
}
