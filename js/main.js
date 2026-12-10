import { Stage, DEFAULT_CAM } from './stage.js';
import { POSES, makeDefaultSkin } from './player.js';
import { MAXL } from './shaders.js';
import { loadBbmodelFile, parseBbmodel } from './bbmodel.js';
import { makeZip } from './zip.js';
import { idbGet, idbSet, writeProject, pickProject, baseName } from './project.js';
import { DEFAULT_PRESET } from './default-preset.js';

/* ---------------- state ---------------- */

let lid = 0;
const NEUTRAL_CC = { tone: true, exposure: 0, contrast: 1, saturation: 1, vibrance: 0, hue: 0, temp: 0, tint: 0, gamma: 1, vignette: 0 };

const S = {
  view: { fov: 45, roll: 0, aspect: '16:9', bgMode: 'gradient', bg1: '#1a1230', bg2: '#4b1a5e', bgAngle: 60, mode: 'camera', grid: true },
  cam: { ...DEFAULT_CAM },
  model: { scale: 1, slim: false, rotX: 0, rotY: -20, rotZ: 0, posX: 0, posY: 0, posZ: 0 },
  pose: JSON.parse(JSON.stringify(POSES.Hero)),
  offs: { head: [0, 0, 0], body: [0, 0, 0], armR: [0, 0, 0], armL: [0, 0, 0], legR: [0, 0, 0], legL: [0, 0, 0] },
  ambient: { color: '#4d3fb0', intensity: 0.3 },
  wrap: 0.05,
  glowPower: 2,
  rimPower: 3,
  viewDep: 0.6,
  glowBg: 0.6,
  bleed: 0,
  smooth: 0,
  shadow: { opacity: 0.7, gradient: 1, fade: 0.2, soft: 0.45, floor: true, floorOpacity: 0.55, floorGradient: 0.6, floorFade: 4, color: '#05050d' },
  lights: [],
  edges: { on: false, color: '#ffb000', width: 1.4, opacity: 0.9, soft: 0.3, intensity: 1, overlay: false, falloff: 0.85, corner: 0.6, tint: 0.6 },
  line: { on: true, width: 3, opacity: 0.85, color: '#ffffff', tint: 0.35, auto: true, angle: 135, inner: true },
  bloom: { strength: 0.2, threshold: 1.0, radius: 6 },
  cc: { ...NEUTRAL_CC, contrast: 1.08, saturation: 1.08, vibrance: 0.15, vignette: 0.25 },
};

function newLight(type, over = {}) {
  const id = ++lid;
  const a = Math.random() * Math.PI * 2;
  const base = {
    id, type, name: `Light ${id}`, enabled: true, shadow: false, color: '#ffffff',
    intensity: type === 'dir' ? 1.4 : 2.2, distance: type === 'dir' ? 0 : 10,
    x: +(Math.cos(a) * 3).toFixed(2), y: 2.5, z: +(Math.sin(a) * 3).toFixed(2),
    glow: 0.3, glowRadius: 2.5, tint: 0.5, inner: 0.6, cone: 35, penumbra: 0.4,
  };
  return { ...base, ...over };
}

S.lights.push(
  newLight('point', { name: 'Key', color: '#fff0dc', intensity: 1.8, distance: 12, x: -2.8, y: 3.2, z: 2.6, glow: 1.6, glowRadius: 3.4, inner: 0.9, shadow: true }),
  newLight('point', { name: 'Rim', color: '#2de2e6', intensity: 1.6, distance: 10, x: 3, y: 2, z: -2.2, glow: 0.3, inner: 2.2 }),
  newLight('point', { name: 'Fill', color: '#9a7bff', intensity: 0.6, distance: 10, x: 2.5, y: 0.6, z: 3.2, glow: 0, inner: 0.4 }),
);

/* ---------------- boot ---------------- */

const $ = (s, r = document) => r.querySelector(s);
const canvas = $('#view');
const stage = new Stage(canvas, S);
window.mccandy = { stage, S };

/* ---------------- tiny ui kit ---------------- */

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const decimals = (step) => (String(step).split('.')[1] || '').length;
const redraw = () => stage.invalidate();
const svg = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  camera: svg('<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/>'),
  free: svg('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><path d="M5.6 5.6l2 2M16.4 16.4l2 2M18.4 5.6l-2 2M7.6 16.4l-2 2" opacity=".5"/>'),
  align: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  translate: svg('<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>'),
  rotate: svg('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>'),
  scale: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1"/>'),
  grid: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M3.5 9.2h17M3.5 14.8h17M9.2 3.5v17M14.8 3.5v17"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  copy: svg('<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
};

const regs = [];   // static controls
let lregs = [];    // light-card controls (rebuilt)
const objRegs = [];  // selected-object controls (rebuilt)
let skinRev = 0;     // bumped when the skin image changes (autosave change detection)
let batchIO;         // batch tab settings, set by buildBatch
let paintObjects = () => {};
const refreshAll = () => { regs.forEach((f) => f()); lregs.forEach((f) => f()); objRegs.forEach((f) => f()); };

function slider(parent, label, obj, key, min, max, step, list = regs, onInput) {
  const def = obj[key];
  const row = el('div', 'row');
  const lb = el('label', null, label);
  lb.title = 'Double-click to reset';
  const inp = el('input');
  inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = obj[key];
  inp.setAttribute('aria-label', label);
  const out = el('input', 'num');
  out.type = 'number'; out.step = step; out.setAttribute('aria-label', `${label} value`);
  const upd = () => { inp.value = obj[key]; if (document.activeElement !== out) out.value = (+obj[key]).toFixed(decimals(step)); };
  out.addEventListener('input', () => { const v = parseFloat(out.value); if (Number.isFinite(v)) { obj[key] = v; inp.value = v; if (onInput) onInput(); redraw(); } });
  out.addEventListener('change', () => { upd(); });
  out.addEventListener('blur', () => { upd(); });
  inp.addEventListener('input', () => { obj[key] = +inp.value; upd(); if (onInput) onInput(); redraw(); });
  lb.addEventListener('dblclick', () => { obj[key] = def; upd(); if (onInput) onInput(); redraw(); });
  row.append(lb, inp, out);
  parent.append(row);
  list.push(upd);
  upd();
}

function colorPick(parent, label, obj, key, list = regs, onInput) {
  const row = el('div', 'row plain');
  const lb = el('label', null, label);
  const inp = el('input');
  inp.type = 'color'; inp.value = obj[key];
  inp.setAttribute('aria-label', label);
  inp.addEventListener('input', () => { obj[key] = inp.value; if (onInput) onInput(); redraw(); });
  row.append(lb, inp);
  parent.append(row);
  list.push(() => { inp.value = obj[key]; });
}

function check(parent, label, obj, key, list = regs, onChange) {
  const lb = el('label', 'check');
  const inp = el('input');
  inp.type = 'checkbox'; inp.checked = !!obj[key];
  inp.addEventListener('change', () => { obj[key] = inp.checked; if (onChange) onChange(); redraw(); });
  lb.append(inp, document.createTextNode(label));
  parent.append(lb);
  list.push(() => { inp.checked = !!obj[key]; });
}

function section(parent, title, open = false) {
  const d = el('details', 'sec');
  d.open = open;
  d.append(el('summary', null, title));
  const body = el('div', 'body');
  d.append(body);
  parent.append(d);
  return body;
}

const page = (n) => $(`.page[data-page="${n}"]`);

/* ---------------- MODEL page ---------------- */

(function buildModel() {
  const p = page('model');

  const sk = section(p, 'Skin', true);
  const btns = el('div', 'btns');
  const up = el('label', 'btn small', 'Upload skin…');
  up.style.cursor = 'pointer';
  const file = el('input');
  file.type = 'file'; file.accept = 'image/png';
  up.append(file);
  const reset = el('button', 'btn small', 'Default skin');
  btns.append(up, reset);
  sk.append(btns);
  check(sk, 'Slim arms (3px)', S.model, 'slim');
  sk.append(el('p', 'sub', 'PNG 64×64 or legacy 64×32. Slim arms are auto-detected on upload.'));

  const loadFile = (f) => {
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      S.model.slim = stage.setSkinImage(img);
      skinRev++;
      URL.revokeObjectURL(url);
      refreshAll(); redraw();
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };
  file.addEventListener('change', () => { loadFile(file.files[0]); file.value = ''; });
  const ob = section(p, 'Objects (.bbmodel)', true);
  const bb = el('div', 'btns');
  const bbUp = el('label', 'btn small', 'Add .bbmodel…');
  bbUp.style.cursor = 'pointer';
  const bbFile = el('input');
  bbFile.type = 'file'; bbFile.accept = '.bbmodel,application/json'; bbFile.multiple = true;
  bbUp.append(bbFile);
  bb.append(bbUp);
  ob.append(bb);
  check(ob, 'Hide player', S.model, 'hidePlayer', regs, () => paintOutliner());
  const bbList = el('div', 'objs');
  const bbDetail = el('div', 'objdetail');
  ob.append(bbList, bbDetail);
  const bbNote = el('p', 'sub', 'Geometry + textures (cubes, meshes, box/per-face UV). Click a part in the viewport to pose that bone, Shift+click for the whole object. Animations are ignored.');
  ob.append(bbNote);
  const D2R = Math.PI / 180;
  const rotProxy = (o, axis) => ({ get v() { return +(o.rotation[axis] / D2R).toFixed(1); }, set v(x) { o.rotation[axis] = x * D2R; } });
  const sclProxy = (o) => ({ get v() { return +o.scale.x.toFixed(3); }, set v(x) { o.scale.setScalar(x); } });
  const posProxy = (o, axis) => ({ get v() { return +o.position[axis].toFixed(3); }, set v(x) { o.position[axis] = x; } });
  paintObjects = () => {
    bbList.replaceChildren(); bbDetail.replaceChildren(); objRegs.length = 0;
    const cur = stage.sel && stage.sel.obj;
    stage.extras.forEach((g) => {
      const row = el('div', 'objrow' + (g === cur ? ' on' : ''));
      const nm = el('button', 'objname', g.userData.name);
      nm.addEventListener('click', () => { selectObj({ kind: 'extra', obj: g }); syncTools(); });
      const del = el('button', 'btn small ghost icon');
      del.innerHTML = ICON.x; del.title = 'Remove'; del.setAttribute('aria-label', 'Remove');
      del.addEventListener('click', () => deleteExtra(g));
      const dup = el('button', 'btn small ghost icon dup');
      dup.innerHTML = ICON.copy; dup.title = 'Duplicate (Ctrl+D)'; dup.setAttribute('aria-label', 'Duplicate');
      dup.addEventListener('click', () => duplicateExtra(g));
      row.append(nm, dup, del);
      bbList.append(row);
    });
    if (!cur) return;
    const sel = stage.sel;
    const tr = el('div', 'subsec');
    tr.append(el('h4', null, 'Transform'));
    ['x', 'y', 'z'].forEach((ax) => slider(tr, `Pos ${ax.toUpperCase()}`, posProxy(cur, ax), 'v', -8, 8, 0.01, objRegs));
    slider(tr, 'Rotate Y', rotProxy(cur, 'y'), 'v', -180, 180, 1, objRegs);
    slider(tr, 'Scale', sclProxy(cur), 'v', 0.05, 6, 0.01, objRegs);
    bbDetail.append(tr);
    const bones = cur.userData.bones;
    if (!bones.length) return;
    const bs = el('div', 'subsec');
    bs.append(el('h4', null, 'Bones'));
    const list = el('div', 'bones');
    bones.forEach((b) => {
      const bt = el('button', 'bone' + (sel.bone === b ? ' on' : ''), b.name);
      bt.style.paddingLeft = `${8 + b.depth * 12}px`;
      bt.addEventListener('click', () => { selectObj({ kind: 'ebone', obj: cur, bone: b }); syncTools(); });
      list.append(bt);
    });
    bs.append(list);
    if (sel.bone) {
      const b = sel.bone;
      bs.append(el('h4', null, `Bone: ${b.name}`));
      ['x', 'y', 'z'].forEach((ax, i) => slider(bs, `Rot ${ax.toUpperCase()}`, rotProxy(b.grp, ax), 'v', -180, 180, 1, objRegs));
      ['x', 'y', 'z'].forEach((ax) => slider(bs, `Move ${ax.toUpperCase()}`, posProxy(b.grp, ax), 'v', +(b.restPos[ax] - 16).toFixed(2), +(b.restPos[ax] + 16).toFixed(2), 0.05, objRegs));
      const rb = el('button', 'btn small', 'Reset bone');
      rb.addEventListener('click', () => { b.grp.rotation.set(...b.rest); b.grp.position.copy(b.restPos); refreshAll(); redraw(); });
      const ra = el('button', 'btn small', 'Reset all bones');
      ra.addEventListener('click', () => { bones.forEach((x) => { x.grp.rotation.set(...x.rest); x.grp.position.copy(x.restPos); }); refreshAll(); redraw(); });
      const bw = el('div', 'btns'); bw.append(rb, ra); bs.append(bw);
    }
    bbDetail.append(bs);
  };
  const loadBb = async (files) => {
    const msgs = [];
    for (const f of files) {
      if (!f) continue;
      try {
        const { obj, notes } = stage.addBbmodel(await loadBbmodelFile(f), f.name);
        msgs.push(`${f.name}${notes.length ? ` (${notes.join('; ')})` : ''}`);
        selectObj({ kind: 'extra', obj });
      } catch (e) { msgs.push(`${f.name}: ${e.message}`); }
    }
    bbNote.textContent = msgs.join(' · ');
    paintObjects(); syncTools(); refreshAll(); redraw();
  };
  bbFile.addEventListener('change', () => { loadBb([...bbFile.files]); bbFile.value = ''; });

  reset.addEventListener('click', () => { S.model.slim = stage.setSkinImage(makeDefaultSkin()); skinRev++; refreshAll(); redraw(); });

  const st = $('#stage');
  ['dragenter', 'dragover'].forEach((ev) => st.addEventListener(ev, (e) => { e.preventDefault(); st.classList.add('drop'); }));
  ['dragleave', 'drop'].forEach((ev) => st.addEventListener(ev, (e) => { e.preventDefault(); st.classList.remove('drop'); }));
  st.addEventListener('drop', (e) => { const fs = [...e.dataTransfer.files]; if (fs[0] && /\.mccandy$/i.test(fs[0].name)) { openFile(fs[0]); return; } if (e.shiftKey && fs[0] && fs[0].type.startsWith('image/')) { setRef(fs[0]); return; } const bbs = fs.filter((f) => /\.bbmodel$/i.test(f.name)); if (bbs.length) loadBb(bbs); else loadFile(fs[0]); });

  const po = section(p, 'Pose', true);
  const pb = el('div', 'btns');
  Object.keys(POSES).forEach((name) => {
    const b = el('button', 'btn small', name);
    b.addEventListener('click', () => {
      const np = stage.presetPose(name);
      Object.keys(np).forEach((k) => { np[k].forEach((v, i) => { S.pose[k][i] = v; }); S.offs[k].fill(0); });
      refreshAll(); redraw();
    });
    pb.append(b);
  });
  po.append(pb);
  const names = { head: 'Head', body: 'Body', armR: 'Right arm', armL: 'Left arm', legR: 'Right leg', legL: 'Left leg' };
  Object.keys(names).forEach((k) => {
    const d = section(po, names[k]);
    slider(d, 'Pitch', S.pose[k], 0, -180, 180, 1);
    slider(d, 'Turn', S.pose[k], 1, -180, 180, 1);
    slider(d, 'Roll', S.pose[k], 2, -180, 180, 1);
    slider(d, 'Move X', S.offs[k], 0, -1, 1, 0.01);
    slider(d, 'Move Y', S.offs[k], 1, -1, 1, 0.01);
    slider(d, 'Move Z', S.offs[k], 2, -1, 1, 0.01);
  });

  const tr = section(p, 'Transform');
  slider(tr, 'Scale', S.model, 'scale', 0.1, 4, 0.01);
  slider(tr, 'Turn', S.model, 'rotY', -180, 180, 1);
  slider(tr, 'Tilt', S.model, 'rotX', -90, 90, 1);
  slider(tr, 'Lean', S.model, 'rotZ', -90, 90, 1);
  slider(tr, 'Lift', S.model, 'posY', -1, 2, 0.01);
  slider(tr, 'Move X', S.model, 'posX', -4, 4, 0.01);
  slider(tr, 'Move Z', S.model, 'posZ', -4, 4, 0.01);

  const cm = section(p, 'Camera');
  slider(cm, 'Field of view', S.view, 'fov', 10, 90, 1);
  slider(cm, 'Dutch roll', S.view, 'roll', -45, 45, 0.5);
  const cp = section(p, 'Camera position');
  [['x', 'Cam X'], ['y', 'Cam Y'], ['z', 'Cam Z'], ['tx', 'Aim X'], ['ty', 'Aim Y'], ['tz', 'Aim Z']].forEach(([k, l]) => slider(cp, l, S.cam, k, -12, 12, 0.01));
  cp.append(el('p', 'sub', 'Render camera position and the point it looks at. Same values the viewport gizmo edits in Free view.'));
  const rv = el('button', 'btn small', 'Reset view');
  rv.addEventListener('click', () => { stage.resetCamera(); refreshAll(); redraw(); });
  cm.append(rv);

  const bg = section(p, 'Background', true);
  bg.id = 'bgbody';
  const row = el('div', 'row plain');
  row.append(el('label', null, 'Mode'));
  const sel = el('select');
  [['transparent', 'Transparent'], ['solid', 'Solid'], ['gradient', 'Gradient']].forEach(([v, t]) => {
    const o = el('option', null, t); o.value = v; sel.append(o);
  });
  sel.value = S.view.bgMode;
  sel.addEventListener('change', () => { S.view.bgMode = sel.value; redraw(); });
  row.append(sel);
  bg.append(row);
  colorPick(bg, 'Color A', S.view, 'bg1');
  colorPick(bg, 'Color B', S.view, 'bg2');
  slider(bg, 'Gradient angle', S.view, 'bgAngle', 0, 360, 1);
  regs.push(() => { sel.value = S.view.bgMode; });
})();

/* ---------------- LIGHTS page ---------------- */

let selId = null;
const lightsPage = page('lights');
const addBar = el('div', 'btns');
addBar.style.marginBottom = '12px';
const addBtns = [['point', '+ Point'], ['spot', '+ Spot'], ['dir', '+ Sun']].map(([t, label]) => {
  const b = el('button', 'btn small', label);
  b.addEventListener('click', () => {
    if (S.lights.length >= MAXL) return;
    const l = newLight(t);
    S.lights.push(l);
    selId = l.id;
    renderLights(); redraw();
  });
  addBar.append(b);
  return b;
});
const lightList = el('div');
lightsPage.append(addBar, lightList);

const ambBody = section(lightsPage, 'Ambient & softness', false);
colorPick(ambBody, 'Ambient color', S.ambient, 'color');
slider(ambBody, 'Ambient', S.ambient, 'intensity', 0, 2, 0.01);
slider(ambBody, 'Wrap softness', S, 'wrap', 0, 1, 0.01);
slider(ambBody, 'Smooth shading', S, 'smooth', 0, 1.5, 0.01);
ambBody.append(el('p', 'sub', 'Rounds the normals across every box so neighbouring faces blend into each other instead of a hard lit/dark step. 0 = flat faces.'));

function renderLights() {
  lregs = [];
  lightList.textContent = '';
  addBtns.forEach((b) => { b.disabled = S.lights.length >= MAXL; });
  S.lights.forEach((l) => {
    const d = el('details', 'light');
    d.dataset.id = l.id;
    d.open = l.id === selId;
    d.classList.toggle('sel', l.id === selId);
    const sum = el('summary');
    const sw = el('span', 'sw');
    sw.style.background = l.color;
    sum.append(sw, el('span', 'nm', l.name), el('span', 'ty', { point: 'Point', spot: 'Spot', dir: 'Sun' }[l.type]));
    d.append(sum);
    d.addEventListener('toggle', () => { if (d.open) { selId = l.id; markSel(); } });
    const body = el('div', 'body');
    d.append(body);

    colorPick(body, 'Color', l, 'color', lregs, () => { sw.style.background = l.color; paintHandles(); paintOutliner(); });
    slider(body, 'Intensity', l, 'intensity', 0, 10, 0.05, lregs);
    slider(body, 'Color tint', l, 'tint', 0, 1, 0.01, lregs);
    if (l.type !== 'dir') slider(body, 'Distance', l, 'distance', 0, 30, 0.5, lregs);
    slider(body, 'X', l, 'x', -8, 8, 0.05, lregs);
    slider(body, 'Y', l, 'y', -4, 8, 0.05, lregs);
    slider(body, 'Z', l, 'z', -8, 8, 0.05, lregs);
    if (l.type !== 'dir') {
      slider(body, 'Gradient glow', l, 'glow', 0, 3, 0.05, lregs);
      slider(body, 'Glow radius', l, 'glowRadius', 0.5, 8, 0.1, lregs);
    }
    slider(body, 'Inner glow', l, 'inner', 0, 3, 0.05, lregs);
    if (l.type === 'spot') {
      slider(body, 'Cone angle', l, 'cone', 5, 80, 1, lregs);
      slider(body, 'Penumbra', l, 'penumbra', 0, 1, 0.01, lregs);
    }
    check(body, 'Enabled', l, 'enabled', lregs, () => { paintHandles(); paintOutliner(); });
    check(body, 'Casts the shadow', l, 'shadow', lregs, () => {
      if (l.shadow) S.lights.forEach((o) => { if (o !== l) o.shadow = false; });
      refreshAll();
    });
    const acts = el('div', 'btns');
    const dup = el('button', 'btn small', 'Duplicate');
    dup.title = 'Duplicate (Ctrl+D)';
    dup.disabled = S.lights.length >= MAXL;
    dup.addEventListener('click', () => duplicateLight(l));
    const del = el('button', 'btn small', 'Delete');
    del.title = 'Delete (Del)';
    del.addEventListener('click', () => deleteLight(l));
    acts.append(dup, del);
    body.append(acts);
    lightList.append(d);
  });
  markSel();
  paintOutliner();
}

function markSel() {
  if (selId != null && S.lights.some((l) => l.id === selId)) stage.select({ kind: 'light', id: selId });
  lightList.querySelectorAll('.light').forEach((d) => d.classList.toggle('sel', +d.dataset.id === selId));
  paintHandles();
}

/* ---------------- light handles on the viewport ---------------- */

const handlesEl = $('#handles');
const frame = $('#frame');
let lastScreen = [];

function paintHandles() {
  const ids = new Set(S.lights.map((l) => l.id));
  [...handlesEl.children].forEach((h) => { if (!ids.has(+h.dataset.id)) h.remove(); });
  S.lights.forEach((l) => {
    let h = handlesEl.querySelector(`[data-id="${l.id}"]`);
    if (!h) {
      h = el('div', 'handle');
      h.dataset.id = l.id;
      h.title = 'Drag to move light';
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        h.setPointerCapture(e.pointerId);
        selId = l.id; markSel();
        stage.select({ kind: 'light', id: l.id });
        const open = lightList.querySelector(`[data-id="${l.id}"]`);
        if (open) open.open = true;
      });
      h.addEventListener('pointermove', (e) => {
        if (!h.hasPointerCapture(e.pointerId)) return;
        const r = frame.getBoundingClientRect();
        stage.dragLight(l, ((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
        refreshAll();
      });
      handlesEl.append(h);
    }
    h.style.color = l.color;
    h.style.background = l.color;
    h.classList.toggle('off', !l.enabled);
    h.classList.toggle('sel', l.id === selId);
    const s = lastScreen.find((o) => o.id === l.id);
    if (s) {
      h.style.left = `${s.x * 100}%`;
      h.style.top = `${s.y * 100}%`;
      h.style.display = s.vis ? '' : 'none';
    }
  });
}
stage.onFrame = (ls) => { lastScreen = ls; paintHandles(); };

/* ---------------- STYLE page ---------------- */

(function buildStyle() {
  const p = page('style');

  const ln = section(p, 'Line highlights', true);
  check(ln, 'Enabled', S.line, 'on');
  slider(ln, 'Width', S.line, 'width', 0.5, 12, 0.1);
  slider(ln, 'Opacity', S.line, 'opacity', 0, 1, 0.01);
  slider(ln, 'Color tint', S.line, 'tint', 0, 1, 0.01);
  colorPick(ln, 'Line color', S.line, 'color');
  check(ln, 'Follow the key light', S.line, 'auto');
  slider(ln, 'Manual angle', S.line, 'angle', 0, 360, 1);
  check(ln, 'Highlight inner edges (arm over body…)', S.line, 'inner');
  ln.append(el('p', 'sub', 'Additive white line on the edges facing the light. Tint 1 = a brightened version of the underlying color.'));

  const eg = section(p, 'Edge lines (cube outlines)', true);
  check(eg, 'Enabled', S.edges, 'on');
  colorPick(eg, 'Edge color', S.edges, 'color');
  slider(eg, 'Width', S.edges, 'width', 0.5, 14, 0.1);
  slider(eg, 'Opacity', S.edges, 'opacity', 0, 1, 0.01);
  slider(eg, 'Brightness', S.edges, 'intensity', 0, 4, 0.01);
  slider(eg, 'Light falloff', S.edges, 'falloff', 0, 1, 0.01);
  slider(eg, 'Light color tint', S.edges, 'tint', 0, 1, 0.01);
  slider(eg, 'Corner thickness', S.edges, 'corner', 0, 4, 0.05);
  slider(eg, 'Glow softness', S.edges, 'soft', 0, 1, 0.01);
  check(eg, 'Include 2nd skin layer', S.edges, 'overlay');
  eg.append(el('p', 'sub', 'A line along every cube edge, hidden behind faces. Light falloff: strength follows the intensity of each light and distance (0 = even everywhere). Light color tint: the line picks up the color of the lights reaching it. Corner thickness: the line swells towards the corners. Softness 0 = crisp, 1 = halo.'));

  const gl = section(p, 'Glow shaping', true);
  slider(gl, 'Gradient falloff', S, 'glowPower', 0.5, 6, 0.05);
  slider(gl, 'Inner glow spread', S, 'rimPower', 0.5, 8, 0.05);
  slider(gl, 'Edge focus', S, 'viewDep', 0, 1, 0.01);
  slider(gl, 'Background glow', S, 'glowBg', 0, 2, 0.01);
  slider(gl, 'Back-light bleed', S, 'bleed', 0, 2, 0.01);
  gl.append(el('p', 'sub', 'Strength is set per light (Lights tab): gradient glow brightens surfaces near the light; inner glow bleeds the light color through edges when the light is behind or grazing.'));

  const bl = section(p, 'Bloom', true);
  slider(bl, 'Strength', S.bloom, 'strength', 0, 2, 0.01);
  slider(bl, 'Threshold', S.bloom, 'threshold', 0, 3, 0.01);
  slider(bl, 'Radius', S.bloom, 'radius', 1, 20, 0.5);

  const sh = section(p, 'Shadow', true);
  slider(sh, 'Opacity', S.shadow, 'opacity', 0, 1, 0.01);
  slider(sh, 'Gradient', S.shadow, 'gradient', 0, 1, 0.01);
  slider(sh, 'Fade distance', S.shadow, 'fade', 0.02, 8, 0.01);
  slider(sh, 'Edge softness', S.shadow, 'soft', 0, 3, 0.01);
  check(sh, 'Floor shadow', S.shadow, 'floor');
  slider(sh, 'Floor opacity', S.shadow, 'floorOpacity', 0, 1, 0.01);
  slider(sh, 'Floor gradient', S.shadow, 'floorGradient', 0, 1, 0.01);
  slider(sh, 'Floor fade dist.', S.shadow, 'floorFade', 0.02, 12, 0.01);
  colorPick(sh, 'Floor color', S.shadow, 'color');
  sh.append(el('p', 'sub', 'Gradient and Fade distance shape the shadow on the model; the floor has its own two sliders. Gradient fades the shadow with distance from whatever casts it (smaller Fade distance = shorter, stronger fade). Edge softness blurs the edge more the farther it is from the caster. Pick the shadow caster in the Lights tab.'));
})();

/* ---------------- COLOR page ---------------- */

(function buildColor() {
  const p = page('color');
  const b = section(p, 'Color correction', true);
  check(b, 'Khronos Neutral tone mapping (keeps true colors)', S.cc, 'tone');
  slider(b, 'Exposure', S.cc, 'exposure', -2, 2, 0.01);
  slider(b, 'Contrast', S.cc, 'contrast', 0.5, 1.8, 0.01);
  slider(b, 'Saturation', S.cc, 'saturation', 0, 2.5, 0.01);
  slider(b, 'Vibrance', S.cc, 'vibrance', -1, 1.5, 0.01);
  slider(b, 'Hue', S.cc, 'hue', -180, 180, 1);
  slider(b, 'Temperature', S.cc, 'temp', -1, 1, 0.01);
  slider(b, 'Tint', S.cc, 'tint', -1, 1, 0.01);
  slider(b, 'Gamma', S.cc, 'gamma', 0.4, 2.2, 0.01);
  slider(b, 'Vignette', S.cc, 'vignette', 0, 1, 0.01);
  const r = el('button', 'btn small', 'Reset to neutral');
  r.addEventListener('click', () => { Object.assign(S.cc, NEUTRAL_CC); refreshAll(); redraw(); });
  b.append(r);
})();


/* ---------------- REFERENCE image (preview only, never exported) ---------------- */

const REF = { on: true, opacity: 1, scale: 1, x: 0, y: 0, rot: 0, flip: false, front: false, inExport: true };
const refEl = $('#ref');
let refUrl = null;
let refData = null, refRev = 0;   // data URL stored in projects
function paintRef() {
  refEl.hidden = !(refUrl && REF.on);
  refEl.style.opacity = REF.opacity;
  refEl.style.zIndex = REF.front ? 2 : 0;
  stage.refBehind = !!(refUrl && REF.on && !REF.front);
  redraw();
  refEl.style.transform = `translate(${REF.x}%, ${REF.y}%) rotate(${REF.rot}deg) scale(${REF.flip ? -REF.scale : REF.scale}, ${REF.scale})`;
}
function setRef(file) {
  if (!file || !file.type.startsWith('image/')) return;
  if (refUrl) URL.revokeObjectURL(refUrl);
  refUrl = URL.createObjectURL(file);
  refEl.src = refUrl; REF.on = true;
  const url = refUrl, fr = new FileReader();
  fr.onload = () => { if (url === refUrl) { refData = fr.result; refRev++; } };
  fr.readAsDataURL(file);
  paintRef(); refreshAll();
}
(function buildRef() {
  const b = el('div', 'subsec');
  $('#bgbody').append(b);
  b.append(el('h4', null, 'Image'));
  const up = el('label', 'btn small', 'Upload image…');
  const inp = el('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.addEventListener('change', () => { setRef(inp.files[0]); inp.value = ''; });
  up.append(inp);
  const clr = el('button', 'btn small', 'Remove');
  clr.addEventListener('click', () => { if (refUrl) URL.revokeObjectURL(refUrl); refUrl = null; refData = null; refRev++; refEl.removeAttribute('src'); paintRef(); });
  const row = el('div', 'btns'); row.append(up, clr); b.append(row);
  slider(b, 'Scale', REF, 'scale', 0.1, 4, 0.01, regs, paintRef);
  slider(b, 'Move X %', REF, 'x', -100, 100, 0.5, regs, paintRef);
  slider(b, 'Move Y %', REF, 'y', -100, 100, 0.5, regs, paintRef);
  slider(b, 'Rotate', REF, 'rot', -180, 180, 0.5, regs, paintRef);
  slider(b, 'Opacity', REF, 'opacity', 0, 1, 0.01, regs, paintRef);
  check(b, 'Show', REF, 'on', regs, paintRef);
  check(b, 'Flip horizontally', REF, 'flip', regs, paintRef);
  check(b, 'Include in export', REF, 'inExport', regs, paintRef);
  check(b, 'On top of the model (tracing only, never exported)', REF, 'front', regs, paintRef);
  b.append(el('p', 'sub', 'The image sits behind the model and keeps its proportions. Shift+drop it on the viewport or paste with Ctrl+V. Double-click a slider label to reset it.'));
})();
window.addEventListener('paste', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(t.type)))) return;
  const it = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.type.startsWith('image/'));
  if (it) { e.preventDefault(); setRef(it.getAsFile()); }
});

/* ---------------- BATCH page ---------------- */

(function buildBatch() {
  const p = page('batch');
  const B = { full: true, one: false, floor: false };
  const SEL = {};   // key -> {on, cut, lines, lineCut}
  const pick = (k) => SEL[k] || (SEL[k] = { on: true, cut: true, lines: 'merged', lineCut: true });
  const NAMES = { head: 'Head', body: 'Body', armR: 'Right arm', armL: 'Left arm', legR: 'Right leg', legL: 'Left leg' };
  const b = section(p, 'Render parts one by one', true);
  b.append(el('p', 'sub', 'Each selected part becomes its own transparent layer with the same camera, size and frame. Output is a ZIP. Size, aspect and format come from the toolbar.'));
  const list = el('div', 'layers');
  const keys = () => [...Object.keys(NAMES).map((k) => [k, NAMES[k]]), ...stage.extras.map((g, i) => [`m${i}`, g.userData.name])];
  const choice = (label, options, value, onChange) => {
    const wrap = el('label', 'field');
    const sel = el('select');
    options.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; sel.append(o); });
    sel.value = value;
    sel.addEventListener('change', () => onChange(sel.value));
    wrap.append(el('span', null, label), sel);
    return [wrap, sel];
  };
  const CUT = [['cut', 'Cut hidden'], ['whole', 'Whole']];
  const rows = () => {
    list.replaceChildren();
    keys().forEach(([k, label]) => {
      const o = pick(k), row = el('div', 'layer');
      const head = el('label', 'lhead');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = o.on; cb.setAttribute('aria-label', `Render ${label}`);
      head.append(cb, el('span', 'lname', label));
      const [pw, ps] = choice('Part', CUT, o.cut ? 'cut' : 'whole', (v) => { o.cut = v === 'cut'; });
      const [lw, ls] = choice('Lines', [['merged', 'In part'], ['separate', 'Separate'], ['off', 'None']], o.lines, (v) => { o.lines = v; sync(); });
      const [cw, cs] = choice('Line cut', CUT, o.lineCut ? 'cut' : 'whole', (v) => { o.lineCut = v === 'cut'; });
      const sync = () => { ps.disabled = ls.disabled = !o.on; cs.disabled = !o.on || o.lines !== 'separate'; row.classList.toggle('off', !o.on); };
      cb.addEventListener('change', () => { o.on = cb.checked; sync(); });
      const fields = el('div', 'lfields'); fields.append(pw, lw, cw);
      row.append(head, fields); list.append(row);
      sync();
    });
  };
  rows();
  batchIO = {
    get: () => ({ options: { ...B }, layers: JSON.parse(JSON.stringify(SEL)) }),
    set: (d) => {
      Object.assign(B, { full: true, one: false, floor: false }, d && d.options);
      Object.keys(SEL).forEach((k) => delete SEL[k]);
      Object.entries((d && d.layers) || {}).forEach(([k, v]) => Object.assign(pick(k), v));
      rows();
    },
  };
  const bulkBar = (title, items) => {
    const bar = el('div', 'bulk');
    const btns = el('div', 'btns');
    items.forEach(([label, patch]) => {
      const x = el('button', 'btn small', label);
      x.addEventListener('click', () => { keys().forEach(([k]) => Object.assign(pick(k), patch)); rows(); });
      btns.append(x);
    });
    bar.append(el('span', null, title), btns);
    return bar;
  };
  b.append(
    bulkBar('Select', [['All', { on: true }], ['None', { on: false }]]),
    bulkBar('Parts', [['Cut', { cut: true }], ['Whole', { cut: false }]]),
    bulkBar('Lines', [['In part', { lines: 'merged' }], ['Separate', { lines: 'separate' }], ['None', { lines: 'off' }]]),
    bulkBar('Line cut', [['Cut', { lineCut: true }], ['Whole', { lineCut: false }]]),
    list,
  );
  check(b, 'Merge separate lines into one layer', B, 'one');
  check(b, 'Include full frame', B, 'full');
  check(b, 'Floor shadow as separate layer (floor_shadow)', B, 'floor');
  b.append(el('p', 'sub', 'Cut hidden removes pixels covered by other parts; Whole renders the part alone. Separate lines (highlight + edge lines) export as "part_lines": stack it on the part with Normal blending.'));
  $('#tabs').addEventListener('click', (e) => { if (e.target.closest('[data-tab="batch"]')) rows(); });
  const go = el('button', 'btn primary', 'Render batch (ZIP)');
  const msg = el('p', 'sub', '');
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      const w = Math.min(8192, Math.max(64, Math.round(+$('#expw').value) || 1920));
      const h = Math.round(w / aspectOf());
      const fmt = $('#expfmt').value, ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[fmt];
      const fullTrans = $('#exptrans').checked && fmt !== 'image/jpeg';
      // layers need an alpha channel: PNG/WebP only
      const mime = fmt === 'image/jpeg' ? 'image/png' : fmt, lext = mime === 'image/webp' ? 'webp' : 'png';
      if (!keys().some(([k]) => pick(k).on) && !B.full) { msg.textContent = 'Nothing selected.'; return; }
      const withRef = B.full && refInExport();
      const res = await stage.exportBatch(w, h, { pick, full: B.full, fullTrans: fullTrans || withRef, floorLayer: B.floor, oneLineLayer: B.one, mime, onProgress: (i, n) => { msg.textContent = `Rendering ${i}/${n}…`; } });
      if (!res.length) { msg.textContent = 'Nothing selected.'; return; }
      if (withRef) { const f = res.find((r) => r.name === 'full'); f.blob = await composeRef(f.blob, w, h, mime); }
      const files = [];
      // the full frame is encoded with the layer mime type
      for (const r of res) files.push({ name: `${r.name}.${r.blob.type === 'image/jpeg' ? ext : lext}`, data: new Uint8Array(await r.blob.arrayBuffer()) });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(makeZip(files));
      a.download = `mccandy-batch-${w}x${h}-${Date.now()}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      msg.textContent = `Done: ${files.length} images.`;
    } catch (e) { msg.textContent = `Failed: ${e.message}`; }
    finally { go.disabled = false; redraw(); }
  });
  b.append(go, msg);
})();

/* ---------------- tabs, aspect, export ---------------- */

$('#tabs').addEventListener('click', (e) => {
  const t = e.target.closest('button[data-tab]');
  if (!t) return;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b === t));
  document.querySelectorAll('.page').forEach((pg) => pg.classList.toggle('on', pg.dataset.page === t.dataset.tab));
  $('#ptitle').textContent = t.textContent;
});

const aspectOf = () => { const [a, b] = S.view.aspect.split(':').map(Number); return a / b; };
const stageEl = $('#stage');

function fit() {
  const cs = getComputedStyle(stageEl);
  const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const aw = Math.max(120, stageEl.clientWidth - pad);
  const ah = Math.max(120, stageEl.clientHeight - padV);
  const ar = aspectOf();
  let w = aw, h = aw / ar;
  if (h > ah) { h = ah; w = h * ar; }
  frame.style.width = `${Math.floor(w)}px`;
  frame.style.height = `${Math.floor(h)}px`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  stage.setSize(Math.floor(w) * dpr, Math.floor(h) * dpr);
}
new ResizeObserver(fit).observe(stageEl);
$('#aspect').addEventListener('change', (e) => {
  const v = e.target.value.trim().replace(/[x/]/i, ':');
  if (/^\d+(\.\d+)?:\d+(\.\d+)?$/.test(v) && v.split(':').every((n) => +n > 0)) S.view.aspect = v;
  e.target.value = S.view.aspect;
  fit();
});
window.addEventListener('resize', fit);

const clone = (o) => JSON.parse(JSON.stringify(o));
$('#savePreset').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(clone(S), null, 2)], { type: 'application/json' }));
  a.download = 'mccandy-preset.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});
const presetFile = $('#presetFile');
$('#loadPreset').addEventListener('click', () => presetFile.click());
function applyPreset(d) {
  ['view', 'model', 'cam', 'ambient', 'shadow', 'line', 'edges', 'cc', 'bloom'].forEach((k) => { if (d[k]) Object.assign(S[k], d[k]); });
  ['wrap', 'glowPower', 'rimPower', 'viewDep', 'glowBg', 'bleed', 'smooth'].forEach((k) => { if (typeof d[k] === 'number') S[k] = d[k]; });
  if (d.pose) Object.keys(S.pose).forEach((k) => { if (d.pose[k]) d.pose[k].forEach((v, i) => { S.pose[k][i] = v; }); });
  Object.keys(S.offs).forEach((k) => { const o = d.offs && d.offs[k]; S.offs[k].forEach((_, i) => { S.offs[k][i] = o && typeof o[i] === 'number' ? o[i] : 0; }); });
  if (Array.isArray(d.lights)) {
    S.lights = d.lights.slice(0, MAXL).map((l) => newLight(l.type in { point: 1, spot: 1, dir: 1 } ? l.type : 'point', l));
    lid = Math.max(lid, ...S.lights.map((l) => l.id));
    selId = null; renderLights();
  }
  $('#aspect').value = S.view.aspect;
  stage.setMode(S.view.mode); syncTools();
  refreshAll(); fit(); redraw();
}
presetFile.addEventListener('change', async () => {
  const f = presetFile.files[0]; presetFile.value = '';
  if (!f) return;
  try { applyPreset(JSON.parse(await f.text())); } catch (e) { alert('Invalid preset file'); }
});

const refInExport = () => !!(refUrl && REF.on && !REF.front && REF.inExport);

/** draw the reference image (same placement as the preview) under a transparent render */
async function composeRef(blob, w, h, fmt) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (fmt === 'image/jpeg') { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
  const im = refEl, k = Math.min(w / im.naturalWidth, h / im.naturalHeight), dw = im.naturalWidth * k, dh = im.naturalHeight * k;
  g.save();
  g.globalAlpha = REF.opacity;
  g.translate(w / 2 + (REF.x / 100) * w, h / 2 + (REF.y / 100) * h);
  g.rotate((REF.rot * Math.PI) / 180);
  g.scale(REF.flip ? -REF.scale : REF.scale, REF.scale);
  g.drawImage(im, -dw / 2, -dh / 2, dw, dh);
  g.restore();
  const top = await createImageBitmap(blob);
  g.drawImage(top, 0, 0);
  return new Promise((res) => c.toBlob(res, fmt, 0.95));
}

const expBtn = $('#export');
expBtn.addEventListener('click', async () => {
  expBtn.disabled = true;
  const old = expBtn.textContent;
  expBtn.textContent = 'Rendering…';
  try {
    const w = Math.min(8192, Math.max(64, Math.round(+$('#expw').value) || 1920));
    const h = Math.round(w / aspectOf());
    const fmt = $('#expfmt').value, ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[fmt];
    const trans = $('#exptrans').checked && fmt !== 'image/jpeg';
    const withRef = refInExport();
    let blob = await stage.exportPNG(w, h, trans || withRef, withRef ? 'image/png' : fmt);
    if (withRef) blob = await composeRef(blob, w, h, fmt);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mccandy-${w}x${h}${trans || (S.view.bgMode === 'transparent' && fmt !== 'image/jpeg') ? '-alpha' : ''}-${Date.now()}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } finally {
    expBtn.disabled = false;
    expBtn.textContent = old;
  }
});

/* ---------------- viewport tools: camera view, gizmo, picking ---------------- */

const vt = $('#vtools');
const tool = (id, label, title, fn) => {
  const b = el('button', 'vt'); b.dataset.id = id; b.title = title; b.setAttribute('aria-label', label);
  b.innerHTML = `${ICON[id] || ''}<span>${label}</span>`;
  b.addEventListener('click', fn); vt.append(b); return b;
};
const sep = () => vt.append(el('span', 'vsep'));
tool('camera', 'Camera view', 'Look through the render camera (0)', () => setView('camera'));
tool('free', 'Free view', 'Orbit freely and see the camera object (0)', () => setView('free'));
tool('align', 'Camera ← view', 'Snap the render camera to this view', () => { stage.camToView(); syncTools(); refreshAll(); });
sep();
tool('translate', 'Move', 'Move gizmo (G)', () => setGizmo('translate'));
tool('rotate', 'Rotate', 'Rotate gizmo (R)', () => setGizmo('rotate'));
tool('scale', 'Scale', 'Scale gizmo (S) - added .bbmodel objects only', () => setGizmo('scale'));
sep();
tool('grid', 'Grid', 'Floor grid (viewport only, not exported)', () => { S.view.grid = !S.view.grid; syncTools(); redraw(); });

/* ---------------- outliner (scene tree) ---------------- */

const openTab = (n) => $(`#tabs [data-tab="${n}"]`).click();

function paintOutliner() {
  const box = $('#outliner');
  const sel = stage.sel;
  const nodes = [];
  const node = ({ label, depth = 0, on, color, click, toggle }) => {
    const row = el('div', 'onode' + (on ? ' on' : ''));
    const name = el('button', 'oname');
    name.style.paddingLeft = `${10 + depth * 14}px`;
    const icon = el('span', 'oicon' + (color ? ' round' : ''));
    if (color) icon.style.background = color;
    name.append(icon, el('span', null, label));
    name.addEventListener('click', click);
    row.append(name);
    if (toggle) {
      const t = el('button', 'otoggle', toggle.on ? 'on' : 'off');
      t.title = toggle.title; t.setAttribute('aria-label', toggle.title);
      t.addEventListener('click', toggle.click);
      row.append(t);
    }
    nodes.push(row);
  };
  const choose = (target, tab) => () => { openTab(tab); selectObj(target); syncTools(); redraw(); };
  node({
    label: 'Player', on: sel && sel.kind === 'model', click: choose({ kind: 'model' }, 'model'),
    toggle: { on: !S.model.hidePlayer, title: 'Show / hide player', click: () => { S.model.hidePlayer = !S.model.hidePlayer; refreshAll(); paintOutliner(); redraw(); } },
  });
  [['head', 'Head'], ['body', 'Body'], ['armR', 'Right arm'], ['armL', 'Left arm'], ['legR', 'Right leg'], ['legL', 'Left leg']].forEach(([key, label]) => {
    node({ label, depth: 1, on: sel && sel.kind === 'part' && sel.key === key, click: choose({ kind: 'part', key }, 'model') });
  });
  stage.extras.forEach((g) => {
    node({ label: g.userData.name, on: sel && sel.obj === g, click: choose({ kind: 'extra', obj: g }, 'model') });
  });
  S.lights.forEach((l) => {
    node({
      label: l.name, color: l.color, on: sel && sel.kind === 'light' && sel.id === l.id,
      click: () => { selId = l.id; openTab('lights'); renderLights(); selectObj({ kind: 'light', id: l.id }); syncTools(); redraw(); },
      toggle: { on: l.enabled, title: `Enable / disable ${l.name}`, click: () => { l.enabled = !l.enabled; refreshAll(); paintHandles(); paintOutliner(); redraw(); } },
    });
  });
  box.replaceChildren(...nodes);
}

function syncTools() {
  paintOutliner();
  vt.querySelectorAll('.vt').forEach((b) => {
    const id = b.dataset.id;
    const on = { camera: S.view.mode === 'camera', free: S.view.mode === 'free', translate: stage.gizmoMode === 'translate', rotate: stage.gizmoMode === 'rotate', scale: stage.gizmoMode === 'scale', grid: S.view.grid }[id];
    b.classList.toggle('on', !!on);
    if (id === 'align') b.hidden = S.view.mode !== 'free';
    if (id === 'copy' || id === 'trash') b.hidden = !selTarget();
  });
}
function setView(m) { stage.setMode(m); syncTools(); redraw(); }
function setGizmo(m) {
  stage.setGizmoMode(m);
  syncTools();
}
stage.onGizmo = () => { refreshAll(); };

const selectObj = (sel) => {
  stage.select(sel);
  if (sel && sel.kind === 'light') { selId = sel.id; } else { selId = null; }
  lightList.querySelectorAll('.light').forEach((d) => d.classList.toggle('sel', +d.dataset.id === selId));
  paintHandles();
  paintObjects();
};

/* ---------------- duplicate / delete (Ctrl+D, Del, Blockbench-style) ---------------- */

const copyName = (n) => {
  const base = n.replace(/ copy( \d+)?$/, '');
  const taken = new Set([...S.lights.map((l) => l.name), ...stage.extras.map((g) => g.userData.name)]);
  let name = `${base} copy`, i = 2;
  while (taken.has(name)) name = `${base} copy ${i++}`;
  return name;
};
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const note = (msg, ok = false) => {
  const h = $('.hint');
  if (!h.dataset.txt) h.dataset.txt = h.textContent;
  h.textContent = msg; h.classList.toggle('ok', ok); h.classList.toggle('warn', !ok);
  clearTimeout(note.t);
  note.t = setTimeout(() => { h.textContent = h.dataset.txt; h.classList.remove('warn', 'ok'); }, 2600);
};

function duplicateLight(l) {
  if (S.lights.length >= MAXL) { note(`Max ${MAXL} lights reached`); return; }
  const { id, ...rest } = l;
  const c = newLight(l.type, {
    ...rest, name: copyName(l.name), shadow: false,
    x: clampTo(+(l.x + 0.6).toFixed(2), -8, 8), z: clampTo(+(l.z + 0.6).toFixed(2), -8, 8),
  });
  S.lights.splice(S.lights.indexOf(l) + 1, 0, c);
  selId = c.id;
  renderLights();
  selectObj({ kind: 'light', id: c.id });
  syncTools(); refreshAll(); redraw();
  const d = lightList.querySelector(`[data-id="${c.id}"]`);
  if (d) d.scrollIntoView({ block: 'nearest' });
}

function deleteLight(l) {
  S.lights = S.lights.filter((o) => o !== l);
  stage.S = S;
  if (selId === l.id) { selId = null; stage.select(null); }
  renderLights(); syncTools(); redraw();
}

let dupBusy = false;
async function duplicateExtra(g) {
  if (dupBusy || !g.userData.src) { if (!g.userData.src) note('This object has no source data to copy'); return; }
  dupBusy = true;
  try {
    const parsed = await parseBbmodel(structuredClone(g.userData.src));
    parsed.src = g.userData.src;
    const { obj } = stage.addBbmodel(parsed, copyName(g.userData.name));
    obj.position.copy(g.position); obj.position.x += 0.6;
    obj.rotation.copy(g.rotation); obj.scale.copy(g.scale);
    // carry the pose over (bones are in the same order after a re-parse)
    g.userData.bones.forEach((b, i) => {
      const nb = obj.userData.bones[i];
      if (nb) { nb.grp.rotation.copy(b.grp.rotation); nb.grp.position.copy(b.grp.position); }
    });
    selectObj({ kind: 'extra', obj });
    syncTools(); refreshAll(); redraw();
  } catch (e) { note(`Duplicate failed: ${e.message}`); }
  finally { dupBusy = false; }
}

function deleteExtra(g) {
  stage.removeExtra(g);
  paintObjects(); paintHandles(); syncTools(); redraw();
}

/** the object the current selection belongs to: {light} | {extra} | null */
function selTarget() {
  const s = stage.sel;
  if (!s) return null;
  if (s.kind === 'light') { const l = S.lights.find((o) => o.id === s.id); return l ? { light: l } : null; }
  if (s.kind === 'extra' || s.kind === 'ebone') return { extra: s.obj };
  return null;
}
const duplicateSel = () => { const t = selTarget(); if (!t) { note('Select a light or an added model first'); return; } if (t.light) duplicateLight(t.light); else duplicateExtra(t.extra); };
const deleteSel = () => { const t = selTarget(); if (!t) return; if (t.light) deleteLight(t.light); else deleteExtra(t.extra); };

sep();
tool('copy', 'Duplicate', 'Duplicate selected light or model (Ctrl+D)', duplicateSel);
tool('trash', 'Delete', 'Delete selected light or model (Del)', deleteSel);
{ const sel0 = stage.select.bind(stage); stage.select = (x) => { sel0(x); syncTools(); }; }

let down = null;
canvas.addEventListener('pointerdown', (e) => {
  down = e.button === 0 ? { x: e.clientX, y: e.clientY, onGizmo: stage.tc.axis !== null } : null;
});
canvas.addEventListener('pointerup', (e) => {
  if (!down || down.onGizmo || stage.tc.dragging) { down = null; return; }
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  down = null;
  if (moved > 4) return;
  const r = canvas.getBoundingClientRect();
  const hit = stage.pick(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1), e.shiftKey);
  selectObj(hit);
  syncTools();
});
window.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(t.type)))) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); duplicateSel(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Delete') { if (selTarget()) { e.preventDefault(); deleteSel(); } return; }
  if (e.key === '0' || e.code === 'Numpad0') setView(S.view.mode === 'camera' ? 'free' : 'camera');
  else if (e.key === 'g' || e.key === 'G') setGizmo('translate');
  else if (e.key === 'r' || e.key === 'R') setGizmo('rotate');
  else if (e.key === 's' || e.key === 'S') setGizmo('scale');
  else if (e.key === 'Escape') selectObj(null);
  else return;
  e.preventDefault();
});
syncTools();

renderLights();
refreshAll();
fit();
applyPreset(DEFAULT_PRESET);

/* ---------------- PROJECT: save / open / autosave (Blockbench-style) ---------------- */

const AUTOSAVE = 'autosave';
const PROJ = { name: 'untitled', handle: null, saved: '', auto: '', busy: true, blank: null };

const xyz = (v) => [v.x, v.y, v.z];

/** full=true: everything needed to reopen. full=false: cheap fingerprint (heavy assets replaced by revisions). */
function snapshot(full = true) {
  return {
    app: 'mccandy', version: 1,
    state: clone(S),
    skin: full ? stage.skinTex.image.toDataURL('image/png') : skinRev,
    objects: stage.extras.map((g) => ({
      name: g.userData.name,
      src: full ? g.userData.src : g.uuid,
      position: xyz(g.position), rotation: xyz(g.rotation), scale: g.scale.x,
      bones: g.userData.bones.map((b) => ({ rotation: xyz(b.grp.rotation), position: xyz(b.grp.position) })),
    })),
    image: { settings: { ...REF }, data: full ? refData : refRev },
    output: { width: $('#expw').value, format: $('#expfmt').value, transparent: $('#exptrans').checked },
    batch: batchIO.get(),
  };
}
const fingerprint = () => JSON.stringify(snapshot(false), (k, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v));

const loadImg = (src) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => rej(new Error('broken image in project'));
  img.src = src;
});

/** Replace the whole scene. Everything is decoded first, so a broken file leaves the current scene untouched. */
async function applyProject(d) {
  if (!d || d.app !== 'mccandy' || !d.state) throw new Error('not a mccandy project');
  const skin = d.skin ? await loadImg(d.skin) : makeDefaultSkin();
  const objects = [];
  for (const o of d.objects || []) {
    if (!o.src) continue;
    const parsed = await parseBbmodel(structuredClone(o.src));
    parsed.src = o.src;
    objects.push([o, parsed]);
  }
  const image = d.image && d.image.data ? await (await fetch(d.image.data)).blob() : null;

  selectObj(null);
  [...stage.extras].forEach((g) => stage.removeExtra(g));
  stage.setSkinImage(skin); skinRev++;
  S.model.hidePlayer = false;
  applyPreset(d.state);
  objects.forEach(([o, parsed]) => {
    const { obj } = stage.addBbmodel(parsed, o.name);
    obj.position.set(...o.position); obj.rotation.set(...o.rotation); obj.scale.setScalar(o.scale);
    (o.bones || []).forEach((b, i) => {
      const t = obj.userData.bones[i];
      if (t) { t.grp.rotation.set(...b.rotation); t.grp.position.set(...b.position); }
    });
  });

  if (refUrl) URL.revokeObjectURL(refUrl);
  refUrl = image ? URL.createObjectURL(image) : null;
  refData = image ? d.image.data : null; refRev++;
  Object.assign(REF, { on: true, opacity: 1, scale: 1, x: 0, y: 0, rot: 0, flip: false, front: false, inExport: true }, d.image && d.image.settings);
  if (refUrl) { refEl.src = refUrl; await refEl.decode().catch(() => {}); } else refEl.removeAttribute('src');

  const out = d.output || {};
  $('#expw').value = out.width || 1920;
  $('#expfmt').value = out.format || 'image/png';
  $('#exptrans').checked = !!out.transparent;
  batchIO.set(d.batch);
  paintRef(); paintObjects(); refreshAll(); syncTools(); fit(); redraw();
}

function paintProjectName() {
  const dirty = fingerprint() !== PROJ.saved;
  const b = $('#projName');
  b.textContent = PROJ.name;
  b.classList.toggle('dirty', dirty);
  document.title = `${dirty ? '● ' : ''}${PROJ.name} — mccandy`;
  return dirty;
}

let autoWarned = false;
async function autosave() {
  if (PROJ.busy) return;
  const dirty = paintProjectName();
  const fp = fingerprint();
  const key = `${PROJ.name}|${dirty}|${fp}`;
  if (key === PROJ.auto) return;
  PROJ.auto = key;
  try {
    await idbSet(AUTOSAVE, { name: PROJ.name, handle: PROJ.handle, dirty, project: snapshot() });
  } catch (e) {
    PROJ.auto = '';
    if (!autoWarned) { autoWarned = true; note(`Autosave failed: ${e.message}`); }
  }
}

async function save(saveAs = false) {
  if (PROJ.busy) return;
  try {
    const fp = fingerprint();
    const res = await writeProject(JSON.stringify(snapshot()), { name: PROJ.name, handle: PROJ.handle, saveAs });
    if (!res) return;
    PROJ.name = res.name; PROJ.handle = res.handle; PROJ.saved = fp;
    note(`Saved ${res.name}.mccandy`, true);
    await autosave();
  } catch (e) { note(`Save failed: ${e.message}`); }
}

const mayDiscard = () => !paintProjectName() || window.confirm('Discard unsaved changes in this project?');

async function replaceProject(data, name, handle) {
  PROJ.busy = true;
  try {
    await applyProject(data);
    PROJ.name = name; PROJ.handle = handle; PROJ.saved = fingerprint();
  } finally { PROJ.busy = false; }
  await autosave();
}

async function openFile(file, handle = null) {
  if (PROJ.busy || !mayDiscard()) return;
  try { await replaceProject(JSON.parse(await file.text()), baseName(file.name), handle); }
  catch (e) { note(`Could not open ${file.name}: ${e.message}`); }
}
async function openDialog() {
  try {
    const res = await pickProject($('#projFile'));
    if (res) await openFile(res.file, res.handle);
  } catch (e) { note(`Open failed: ${e.message}`); }
}
async function newProject() {
  if (PROJ.busy || !mayDiscard()) return;
  await replaceProject(PROJ.blank, 'untitled', null);
}

const fileMenu = $('#filemenu');
const menu = { projNew: newProject, projOpen: openDialog, projSave: () => save(), projSaveAs: () => save(true) };
Object.entries(menu).forEach(([id, fn]) => $(`#${id}`).addEventListener('click', fn));
$('#projName').addEventListener('click', () => save());
fileMenu.addEventListener('click', (e) => { if (e.target.closest('.drop-list button')) fileMenu.open = false; });
document.addEventListener('pointerdown', (e) => { if (!fileMenu.contains(e.target)) fileMenu.open = false; });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') fileMenu.open = false;
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); save(e.shiftKey); }
  else if (k === 'o') { e.preventDefault(); openDialog(); }
});

(async function initProject() {
  PROJ.blank = snapshot();
  PROJ.saved = fingerprint();
  try {
    const rec = await idbGet(AUTOSAVE);
    if (rec && rec.project) {
      try {
        await applyProject(rec.project);
        PROJ.name = rec.name; PROJ.handle = rec.handle || null;
        PROJ.saved = rec.dirty ? '' : fingerprint();
        note(`Restored ${rec.name} from autosave`, true);
      } catch (e) {
        await idbSet(`${AUTOSAVE}-broken`, rec);   // keep it instead of overwriting
        note(`Autosave could not be restored: ${e.message}`);
      }
    }
  } catch (e) { note(`Autosave unavailable: ${e.message}`); }
  PROJ.busy = false;
  paintProjectName();
  setInterval(autosave, 1500);
  document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(); });
})();
