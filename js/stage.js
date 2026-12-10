import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { TransformControls } from 'three/addons/TransformControls.js';
import { unblend } from './unblend.js';
import { Player, PART_IDS, POSES, normaliseSkin, detectSlim, makeDefaultSkin } from './player.js';
import { MAXL, LIT_VERT, LIT_FRAG, ID_VERT, ID_FRAG, FLOOR_FRAG, FINAL_VERT, FINAL_FRAG, BLUR_FRAG } from './shaders.js';

const TARGET = new THREE.Vector3(0, 1, 0);
const TYPES = { point: 0, spot: 1, dir: 2 };
const SH_RES = 2048;
export const DEFAULT_CAM = { x: 1.5, y: 1.55, z: 3.1, tx: 0, ty: 1, tz: 0 };
const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

const srgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const S_edges = (S) => S.edges || { on: false, color: '#ffb000', width: 1.4, opacity: 0.9, soft: 0.3, intensity: 1, overlay: false, falloff: 0.85, corner: 0.6, tint: 0.6 };

export class Stage {
  constructor(canvas, S) {
    this.canvas = canvas;
    this.S = S;
    this.dirty = true;
    this.raf = 0;
    this.size = { w: 2, h: 2 };
    this.lightScreen = [];
    this.onFrame = null;

    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true,
    }));
    r.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    // rcam = the scene (render) camera, vcam = free viewport camera (Blender: camera view vs. normal view)
    this.rcam = new THREE.PerspectiveCamera(S.view.fov, 16 / 9, 0.05, 100);
    this.vcam = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 200);
    const c0 = S.cam;
    this.vTarget = new THREE.Vector3(c0.tx, c0.ty, c0.tz);
    this.vcam.position.set(c0.x, c0.y, c0.z).sub(this.vTarget).multiplyScalar(1.8).add(this.vTarget).add(new THREE.Vector3(0, 0.6, 0));
    this.rcam.position.set(c0.x, c0.y, c0.z);
    this.camera = this.rcam;
    this.controls = new OrbitControls(this.rcam, canvas);
    this.controls.target.set(c0.tx, c0.ty, c0.tz);
    this.controls.enablePan = true;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 30;
    this.controls.addEventListener('change', () => {
      if (this.camera === this.rcam) {   // camera view: orbiting moves the scene camera (lock camera to view)
        const c = this.S.cam, p = this.rcam.position, t = this.controls.target;
        c.x = p.x; c.y = p.y; c.z = p.z; c.tx = t.x; c.ty = t.y; c.tz = t.z;
        if (this.onGizmo) this.onGizmo();
      }
      this.invalidate();
    });
    this.sel = null;
    this.gizmoMode = 'translate';
    this.onGizmo = null;
    this._exp = false;

    // textures + shared uniforms
    this.skinTex = new THREE.CanvasTexture(makeDefaultSkin());
    this.prepTex(this.skinTex);
    const arr = (n, f) => Array.from({ length: n }, f);
    this.shRT = new THREE.WebGLRenderTarget(SH_RES, SH_RES, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthTexture: new THREE.DepthTexture(SH_RES, SH_RES),
    });
    this.shRT.depthTexture.minFilter = THREE.NearestFilter;
    this.shRT.depthTexture.magFilter = THREE.NearestFilter;
    this.shCam = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
    this.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });

    this.U = {
      uMap: { value: this.skinTex },
      uAmbient: { value: new THREE.Vector3() },
      uWrap: { value: 0 },
      uGlowPower: { value: 2 },
      uBleed: { value: 0 },
      uSmooth: { value: 0 },
      uRimPower: { value: 3 },
      uViewDep: { value: 0 },
      uShadowOpacity: { value: 0.75 },
      uCount: { value: 0 },
      uShadowIdx: { value: -1 },
      uLPos: { value: arr(MAXL, () => new THREE.Vector3()) },
      uLCol: { value: arr(MAXL, () => new THREE.Vector3()) },
      uLDir: { value: arr(MAXL, () => new THREE.Vector3()) },
      uLPar: { value: arr(MAXL, () => new THREE.Vector4()) },
      uLFx: { value: arr(MAXL, () => new THREE.Vector4()) },
      uShadowMap: { value: this.shRT.depthTexture },
      uShadowMat: { value: new THREE.Matrix4() },
      uShadowNear: { value: 0.1 },
      uShadowFar: { value: 50 },
      uShadowOn: { value: 0 },
      uShadowGrad: { value: 0 },
      uShadowFade: { value: 2 },
      uShadowSoft: { value: 0 },
    };

    this.whiteTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.whiteTex.needsUpdate = true;
    const litMat = (overlay, id, o) => new THREE.ShaderMaterial({
      uniforms: { ...this.U, uCut: { value: overlay ? 1 : 0 }, ...(o ? { uMap: { value: o.map || this.whiteTex } } : {}) },
      vertexShader: LIT_VERT, fragmentShader: LIT_FRAG,
      side: o && o.double ? THREE.DoubleSide : THREE.FrontSide,
    });
    const idMat = (overlay, id, o) => new THREE.ShaderMaterial({
      uniforms: { uMap: o ? { value: o.map || this.whiteTex } : this.U.uMap, uCut: { value: overlay ? 1 : 0 }, uId: { value: id } },
      vertexShader: ID_VERT, fragmentShader: ID_FRAG,
      side: o && o.double ? THREE.DoubleSide : THREE.FrontSide,
    });
    this._litMat = litMat; this._idMat = idMat;
    this.extras = [];
    this.player = new Player(litMat, idMat);
    this.scene.add(this.player.root);

    // shadow-catching floor
    this.floorU = {
      ...this.U,
      uFloorColor: { value: new THREE.Vector3() },
      uFloorOpacity: { value: 0.5 },
      uFloorRadius: { value: 6 },
      uShadowOpacityF: { value: 1 },
      // the floor fades on its own: a short self-shadow fade must not erase the ground shadow
      uShadowGrad: { value: 0.6 },
      uShadowFade: { value: 4 },
      uGridOn: { value: 0 },
    };
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: this.floorU, vertexShader: LIT_VERT, fragmentShader: FLOOR_FRAG,
        transparent: true, depthWrite: false, blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.floor.position.y = -0.002;
    this.floor.layers.set(2);
    this.floor.frustumCulled = false;
    this.scene.add(this.floor);

    // post
    const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: true };
    this.rtScene = new THREE.WebGLRenderTarget(2, 2, { ...rtOpts, samples: 4, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rtId = new THREE.WebGLRenderTarget(2, 2, { ...rtOpts, samples: 0, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const bo = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.rtBA = new THREE.WebGLRenderTarget(2, 2, bo);
    this.rtBB = new THREE.WebGLRenderTarget(2, 2, bo);
    this.BU = { uTex: { value: null }, uDir: { value: new THREE.Vector2() }, uMode: { value: 0 }, uThreshold: { value: 1 } };
    this.blurScene = new THREE.Scene();
    const bq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.BU, vertexShader: FINAL_VERT, fragmentShader: BLUR_FRAG,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    }));
    bq.frustumCulled = false;
    this.blurScene.add(bq);
    this.FU = {
      uBloomTex: { value: this.rtBA.texture }, uBloom: { value: 0 }, uTone: { value: 1 },
      uScene: { value: this.rtScene.texture }, uId: { value: this.rtId.texture }, uSize: { value: new THREE.Vector2(2, 2) },
      uLineOn: { value: 1 }, uLineW: { value: 3 }, uLineOpacity: { value: 1 }, uLineTint: { value: 0 }, uLineInner: { value: 1 },
      uLineColor: { value: new THREE.Vector3(1, 1, 1) }, uLineDir: { value: new THREE.Vector2(-0.7, 0.7) },
      uBgMode: { value: 0 }, uBgAngle: { value: 0 }, uBg1: { value: new THREE.Vector3() }, uBg2: { value: new THREE.Vector3() },
      uExposure: { value: 0 }, uContrast: { value: 1 }, uSat: { value: 1 }, uVib: { value: 0 }, uHue: { value: 0 },
      uTemp: { value: 0 }, uTintC: { value: 0 }, uGamma: { value: 1 }, uVignette: { value: 0 },
      uGN: { value: 0 }, uGPow: { value: 2 }, uGBg: { value: 0.6 },
      uGl: { value: arr(MAXL, () => new THREE.Vector4()) },
      uGC: { value: arr(MAXL, () => new THREE.Vector3(1, 1, 1)) },
      uGD: { value: new Array(MAXL).fill(0) },
      uPartMask: { value: this.whiteTex }, uUseMask: { value: 0 },
    };
    this.finalScene = new THREE.Scene();
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.FU, vertexShader: FINAL_VERT, fragmentShader: FINAL_FRAG,
        depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      }),
    );
    quad.frustumCulled = false;
    this.finalScene.add(quad);
    this.finalCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // viewport-only overlay (camera object, gizmo) - never part of the render/export
    this.ov = new THREE.Scene();
    this.tc = new TransformControls(this.camera, canvas);
    this.tc.size = 0.85;
    this.ov.add(this.tc.getHelper());
    this.tc.addEventListener('dragging-changed', (e) => { this.controls.enabled = !e.value; });
    this.tc.addEventListener('objectChange', () => this.gizmoChanged());
    this.tc.addEventListener('change', () => this.invalidate());
    this.hullMat = new THREE.ShaderMaterial({
      uniforms: { uW: { value: 0.03 }, uCol: { value: new THREE.Color(1.0, 0.7, 0.28) } },
      vertexShader: 'uniform float uW; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); wp.xyz += normalize(mat3(modelMatrix) * normalize(position)) * uW; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: 'uniform vec3 uCol; void main(){ gl_FragColor = vec4(uCol, 1.0); }',
      side: THREE.BackSide, transparent: false,
    });
    this.proxy = new THREE.Object3D();
    this.ov.add(this.proxy);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitCam = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), hitMat);
    this.hitTgt = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), hitMat);
    const lineGeo = (n) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); return g; };
    const lineMat = () => new THREE.LineBasicMaterial({ color: 0xdadde8, depthTest: false, transparent: true, opacity: 0.95 });
    this.camLines = new THREE.LineSegments(lineGeo(14), lineMat());
    this.tgtLines = new THREE.LineSegments(lineGeo(4), lineMat());
    [this.camLines, this.tgtLines].forEach((o) => { o.frustumCulled = false; o.renderOrder = 10; });
    this.ov.add(this.hitCam, this.hitTgt, this.camLines, this.tgtLines);
    this.setMode(S.view.mode || 'camera');

    this.setSize(2, 2);
  }

  /* ---------- camera views / selection / gizmo ---------- */

  setMode(m) {
    const S = this.S;
    if (this.camera === this.vcam) this.vTarget.copy(this.controls.target);
    S.view.mode = m;
    if (m === 'camera') {
      this.camera = this.rcam;
      this.controls.object = this.rcam;
      this.rcam.position.set(S.cam.x, S.cam.y, S.cam.z);
      this.controls.target.set(S.cam.tx, S.cam.ty, S.cam.tz);
      if (this.sel && (this.sel.kind === 'cam' || this.sel.kind === 'target')) this.select(null);
    } else {
      this.camera = this.vcam;
      this.controls.object = this.vcam;
      this.controls.target.copy(this.vTarget);
    }
    this.tc.camera = this.camera;
    this.controls.update();
    this.invalidate();
  }

  /** Blender "align camera to view": scene camera takes the free viewport's position and aim */
  camToView() {
    if (this.camera !== this.vcam) return;
    const c = this.S.cam, p = this.vcam.position, t = this.controls.target;
    c.x = p.x; c.y = p.y; c.z = p.z; c.tx = t.x; c.ty = t.y; c.tz = t.z;
    this.setMode('camera');
  }

  resetCamera() {
    if (this.camera === this.rcam) {
      Object.assign(this.S.cam, DEFAULT_CAM);
      this.rcam.position.set(DEFAULT_CAM.x, DEFAULT_CAM.y, DEFAULT_CAM.z);
      this.controls.target.set(DEFAULT_CAM.tx, DEFAULT_CAM.ty, DEFAULT_CAM.tz);
    } else {
      this.vcam.position.set(2.7, 1.9, 5.6);
      this.controls.target.set(0, 1, 0);
    }
    this.controls.update();
    this.invalidate();
  }

  select(sel) {
    this.sel = sel;
    this.syncProxy();
    if (!sel) this.tc.detach();
    else {
      this.tc.attach(sel.kind === 'ebone' ? sel.bone.grp : sel.kind === 'extra' ? sel.obj : sel.kind === 'model' ? this.player.root : sel.kind === 'part' ? this.player.parts[sel.key] : this.proxy);
      this.applyGizmoMode();
    }
    this.invalidate();
  }

  /** scale only applies to added .bbmodel objects; other selections fall back to move */
  applyGizmoMode() {
    const k = this.sel && this.sel.kind;
    if (!['model', 'part', 'extra', 'ebone'].includes(k)) { this.tc.setMode('translate'); return; }
    this.tc.setMode(this.gizmoMode === 'scale' && !(k === 'extra' || k === 'ebone' || k === 'model') ? 'translate' : this.gizmoMode);
  }

  setGizmoMode(m) {
    this.gizmoMode = m;
    this.applyGizmoMode();
    this.invalidate();
  }

  syncProxy() {
    const s = this.sel, S = this.S;
    if (!s || this.tc.dragging) return;
    if (s.kind === 'part' && this.tc.object !== this.player.parts[s.key]) this.tc.attach(this.player.parts[s.key]);
    if (s.kind === 'light') {
      const l = S.lights.find((o) => o.id === s.id);
      if (!l) { this.select(null); return; }
      this.proxy.position.set(l.x, l.y, l.z);
    } else if (s.kind === 'cam') this.proxy.position.set(S.cam.x, S.cam.y, S.cam.z);
    else if (s.kind === 'target') this.proxy.position.set(S.cam.tx, S.cam.ty, S.cam.tz);
    this.proxy.updateMatrixWorld(true);
  }

  gizmoChanged() {
    const s = this.sel, S = this.S, o = this.tc.object;
    if (!s || !o) return;
    const f = (v) => +v.toFixed(3);
    if (s.kind === 'light') {
      const l = S.lights.find((x) => x.id === s.id);
      if (l) { l.x = f(o.position.x); l.y = f(o.position.y); l.z = f(o.position.z); }
    } else if (s.kind === 'cam') { S.cam.x = f(o.position.x); S.cam.y = f(o.position.y); S.cam.z = f(o.position.z); }
    else if (s.kind === 'target') { S.cam.tx = f(o.position.x); S.cam.ty = f(o.position.y); S.cam.tz = f(o.position.z); }
    else if (s.kind === 'extra' || s.kind === 'ebone') { /* transform lives on the object */ }
    else if (s.kind === 'part') {
      const D = THREE.MathUtils.radToDeg;
      const pv = o.userData.pivot || [0, 0, 0];
      if (this.tc.mode === 'rotate') S.pose[s.key] = [f(wrap180(D(o.rotation.x))), f(wrap180(D(o.rotation.y))), f(wrap180(D(o.rotation.z)))];
      else S.offs[s.key] = [f(o.position.x - pv[0]), f(o.position.y - pv[1]), f(o.position.z - pv[2])];
    } else {
      const D = THREE.MathUtils.radToDeg, m = S.model;
      m.posX = f(o.position.x); m.posY = f(o.position.y); m.posZ = f(o.position.z);
      if (this.tc.mode === 'scale') m.scale = Math.max(0.05, f(o.scale.x));
      m.rotX = f(wrap180(D(o.rotation.x))); m.rotY = f(wrap180(D(o.rotation.y))); m.rotZ = f(wrap180(D(o.rotation.z)));
    }
    this.invalidate();
    if (this.onGizmo) this.onGizmo();
  }

  /** click selection: model parts, and (free view only) the camera + its aim point */
  pick(ndcX, ndcY, whole = false) {
    const S = this.S, rc = new THREE.Raycaster();
    rc.layers.enable(1);
    this.applyProj(this.camera);
    rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = [];
    if (S.view.mode === 'free') {
      this.hitCam.position.set(S.cam.x, S.cam.y, S.cam.z);
      this.hitTgt.position.set(S.cam.tx, S.cam.ty, S.cam.tz);
      this.hitCam.updateMatrixWorld(); this.hitTgt.updateMatrixWorld();
      [[this.hitCam, 'cam'], [this.hitTgt, 'target']].forEach(([m, kind]) => {
        const h = rc.intersectObject(m, false)[0];
        if (h) hits.push({ d: h.distance - 0.5, sel: { kind } });
      });
    }
    this.extras.forEach((g) => {
      const h = rc.intersectObject(g, true)[0];
      if (!h) return;
      const bone = whole ? null : this.boneOf(g, h.object);
      hits.push({ d: h.distance, sel: bone ? { kind: 'ebone', obj: g, bone } : { kind: 'extra', obj: g } });
    });
    const ph = this.player.root.visible ? rc.intersectObject(this.player.root, true)[0] : null;
    if (ph) {
      let key = null;
      for (let o = ph.object; o && !key; o = o.parent) key = Object.keys(this.player.parts).find((k) => this.player.parts[k] === o) || null;
      hits.push({ d: ph.distance, sel: whole || !key ? { kind: 'model' } : { kind: 'part', key } });
    }
    hits.sort((a, b) => a.d - b.d);
    return hits.length ? hits[0].sel : null;
  }

  /** selection outline: depth-only copy + back-face hull pushed outward (only the rim stays visible) */
  updateOutline() {
    const s = this.sel;
    const want = s && ['model', 'part', 'extra', 'ebone'].includes(s.kind) ? s : null;
    const key = want ? `${want.kind}:${want.key || ''}:${want.bone ? want.bone.grp.id : want.obj ? want.obj.id : this.player.meshes[0].id}` : '';
    if (key !== this._olKey) {
      this._olKey = key;
      if (this.outline) { this.ov.remove(this.outline); }
      this.outline = null;
      if (want) {
        const src = want.kind === 'ebone' ? want.obj.userData.meshes.filter((m) => { for (let n = m.parent; n; n = n.parent) if (n === want.bone.grp) return true; return false; }) : want.kind === 'extra' ? want.obj.userData.meshes : want.kind === 'model' ? this.player.meshes : this.player.meshes.filter((m) => m.parent === this.player.parts[want.key]);
        this.outline = new THREE.Group();
        this._olSrc = src;
        this._olMeshes = [];
        src.forEach((m) => {
          const d = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ colorWrite: false }));
          const h = new THREE.Mesh(m.geometry, this.hullMat);
          d.renderOrder = 1; h.renderOrder = 2;
          [d, h].forEach((o) => { o.matrixAutoUpdate = false; o.frustumCulled = false; this.outline.add(o); });
          this._olMeshes.push([m, d, h]);
        });
        this.ov.add(this.outline);
      }
    }
    if (this.outline) this._olMeshes.forEach(([m, d, h]) => { d.matrix.copy(m.matrixWorld); h.matrix.copy(m.matrixWorld); });
  }

  updateOverlay() {
    this.updateOutline();
    const S = this.S, free = S.view.mode === 'free';
    [this.camLines, this.tgtLines].forEach((o) => { o.visible = free; });
    if (!free) return;
    const pos = new THREE.Vector3(S.cam.x, S.cam.y, S.cam.z), tg = new THREE.Vector3(S.cam.tx, S.cam.ty, S.cam.tz);
    const dir = tg.clone().sub(pos);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    let right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    let up = new THREE.Vector3().crossVectors(right, dir).normalize();
    const q = new THREE.Quaternion().setFromAxisAngle(dir.clone().negate(), THREE.MathUtils.degToRad(S.view.roll));
    right.applyQuaternion(q); up.applyQuaternion(q);
    const d = 0.9, hh = d * Math.tan(THREE.MathUtils.degToRad(S.view.fov) / 2), hw = hh * (this.size.w / this.size.h);
    const ctr = pos.clone().addScaledVector(dir, d);
    const cn = (sx, sy) => ctr.clone().addScaledVector(right, sx * hw).addScaledVector(up, sy * hh);
    const c = [cn(-1, 1), cn(1, 1), cn(1, -1), cn(-1, -1)];
    const tri = [cn(-0.45, 1), cn(0.45, 1), ctr.clone().addScaledVector(right, 0).addScaledVector(up, hh * 1.45)];
    const seg = [[pos, c[0]], [pos, c[1]], [pos, c[2]], [pos, c[3]], [c[0], c[1]], [c[1], c[2]], [c[2], c[3]], [c[3], c[0]], [tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]], [pos, tg]];
    const a = this.camLines.geometry.attributes.position;
    seg.slice(0, 11).forEach(([p0, p1], i) => { a.setXYZ(i * 2, p0.x, p0.y, p0.z); a.setXYZ(i * 2 + 1, p1.x, p1.y, p1.z); });
    a.needsUpdate = true;
    const sel = this.sel && this.sel.kind === 'cam';
    this.camLines.material.color.set(sel ? 0xffb347 : 0xdadde8);
    const t = this.tgtLines.geometry.attributes.position, k = 0.14;
    [[k, 0, 0], [0, k, 0], [0, 0, k]].forEach(([x, y, z], i) => {
      t.setXYZ(i * 2, tg.x - x, tg.y - y, tg.z - z); t.setXYZ(i * 2 + 1, tg.x + x, tg.y + y, tg.z + z);
    });
    t.setXYZ(6, pos.x, pos.y, pos.z); t.setXYZ(7, tg.x, tg.y, tg.z);
    t.needsUpdate = true;
    this.tgtLines.material.color.set(this.sel && this.sel.kind === 'target' ? 0xffb347 : 0xdadde8);
  }

  prepTex(t) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
  }

  /** add a parsed .bbmodel as an independent object (any number); returns it */
  addBbmodel(parsed, name) {
    const g = new THREE.Group();
    g.userData.name = name;
    g.userData.src = parsed.src || null;
    g.userData.meshes = [];
    parsed.items.forEach(({ mesh, tex, double, id }) => {
      const o = { map: tex, double };
      mesh.userData.litMat = this._litMat(true, id, o);
      mesh.userData.idMat = this._idMat(true, id, o);
      mesh.material = mesh.userData.litMat;
      g.userData.meshes.push(mesh);
    });
    g.userData.textures = parsed.textures;
    g.userData.bones = parsed.bones || [];
    g.add(parsed.root);
    const n = this.extras.length + 1;
    g.position.x = (n % 2 ? 1 : -1) * 1.6 * Math.ceil(n / 2);
    this.extras.push(g);
    this.scene.add(g);
    this.invalidate();
    return { obj: g, notes: parsed.notes };
  }

  removeExtra(g) {
    const i = this.extras.indexOf(g);
    if (i < 0) return;
    if (this.sel && this.sel.obj === g) this.select(null);
    this.extras.splice(i, 1);
    this.scene.remove(g);
    g.userData.meshes.forEach((m) => { this.removeEdge(m); m.geometry.dispose(); m.userData.litMat.dispose(); m.userData.idMat.dispose(); });
    g.userData.textures.forEach((t) => t.dispose());
    this.invalidate();
  }

  /** nearest named bone group above a hit object */
  boneOf(g, o) {
    for (let n = o; n && n !== g; n = n.parent) {
      const b = g.userData.bones.find((x) => x.grp === n);
      if (b) return b;
    }
    return null;
  }

  /** Cube-edge outline: screen-width strips along every hard edge. Depth-tested, lit pass only (layer 2).
   *  Strength follows the scene lights (fades away from them) and the line gets thicker towards the corners. */
  edgeMaterial() {
    if (this._edgeMat) return this._edgeMat;
    const U = this.U;
    this._edgeMat = new THREE.ShaderMaterial({
      defines: { MAXL },
      uniforms: {
        uRes: { value: new THREE.Vector2(1, 1) }, uW: { value: 2 }, uPull: { value: 0.015 }, uCorner: { value: 1.5 },
        uCol: { value: new THREE.Vector3(1, 0.7, 0) }, uOp: { value: 1 }, uSoft: { value: 0.4 }, uFall: { value: 0.85 }, uTint: { value: 0.6 },
        uCount: U.uCount, uLPos: U.uLPos, uLCol: U.uLCol, uLPar: U.uLPar,
      },
      vertexShader: `
        attribute vec3 aA; attribute vec3 aB; attribute vec2 aTS;   // t along the edge, side
        uniform vec2 uRes; uniform float uW; uniform float uPull; uniform float uCorner;
        varying float vS; varying float vT; varying vec3 vWP;
        void main() {
          float t = aTS.x;
          vec4 a = modelViewMatrix * vec4(aA, 1.0); vec4 b = modelViewMatrix * vec4(aB, 1.0);
          a.xyz -= normalize(a.xyz) * uPull; b.xyz -= normalize(b.xyz) * uPull;   // towards the camera: no z-fight with the faces
          vec4 ca = projectionMatrix * a, cb = projectionMatrix * b;
          vec2 sa = ca.xy / ca.w * uRes * 0.5, sb = cb.xy / cb.w * uRes * 0.5;
          vec2 d = sb - sa; float l = length(d); d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
          vec2 n = vec2(-d.y, d.x);
          vec4 p = mix(ca, cb, t);
          float ce = smoothstep(0.55, 1.0, abs(2.0 * t - 1.0));   // 0 along the edge .. 1 right at a corner
          float w = uW * (1.0 + uCorner * ce);
          float cap = t < 0.001 ? -1.0 : (t > 0.999 ? 1.0 : 0.0);
          vec2 off = (n * aTS.y * w + d * cap * uW) * 0.5;
          p.xy += off / uRes * 2.0 * p.w;
          gl_Position = p; vS = aTS.y; vT = ce;
          vWP = (modelMatrix * vec4(mix(aA, aB, t), 1.0)).xyz;
        }`,
      fragmentShader: `
        uniform vec3 uCol; uniform float uOp; uniform float uSoft; uniform float uFall; uniform float uCorner; uniform float uTint;
        uniform int uCount; uniform vec3 uLPos[MAXL]; uniform vec3 uLCol[MAXL]; uniform vec4 uLPar[MAXL];
        varying float vS; varying float vT; varying vec3 vWP;
        void main() {
          float e = abs(vS);
          float crisp = 1.0 - smoothstep(0.7, 1.0, e);
          float glow = pow(max(1.0 - e, 0.0), 2.0);
          float a = mix(crisp, glow, uSoft);
          // light response: each light adds its colour * intensity * distance falloff
          vec3 Lc = vec3(0.0);
          for (int i = 0; i < MAXL; i++) {
            if (i >= uCount) break;
            int type = int(uLPar[i].x + 0.5);
            float att = 1.0;
            if (type != 2) {
              float d = length(uLPos[i] - vWP), dist = uLPar[i].y;
              float r = d / (dist > 0.0 ? dist : 12.0);
              att = pow(clamp(1.0 - r * r * r * r, 0.0, 1.0), 2.0) / (1.0 + 4.0 * r * r);
            }
            Lc += uLCol[i] * att;
          }
          float S = max(Lc.r, max(Lc.g, Lc.b));
          float f = 1.0 - exp(-1.6 * S);
          float fall = pow(f, 1.0 + 3.0 * uFall);
          a *= mix(1.0, fall, min(uFall * 1.5, 1.0));
          a *= 1.0 + 0.25 * uCorner * vT * fall;
          a = clamp(a * uOp, 0.0, 1.0);
          vec3 tint = Lc / max(S, 1e-4);                           // colour of the light that reaches this point
          vec3 col = uCol * mix(vec3(1.0), clamp(tint, 0.0, 1.5), uTint);
          gl_FragColor = vec4(col * a, a);
        }`,
      transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    return this._edgeMat;
  }

  buildEdge(mesh) {
    const eg = new THREE.EdgesGeometry(mesh.geometry, 20);
    const p = eg.attributes.position, n = Math.floor(p.count / 2), N = 16, V = (N + 1) * 2;
    const A = new Float32Array(n * V * 3), B = new Float32Array(n * V * 3), TS = new Float32Array(n * V * 2), idx = [];
    for (let i = 0; i < n; i++) {
      for (let s = 0; s <= N; s++) {
        for (let k = 0; k < 2; k++) {
          const v = i * V + s * 2 + k;
          A.set([p.getX(2 * i), p.getY(2 * i), p.getZ(2 * i)], v * 3);
          B.set([p.getX(2 * i + 1), p.getY(2 * i + 1), p.getZ(2 * i + 1)], v * 3);
          TS.set([s / N, k ? 1 : -1], v * 2);
        }
        if (s < N) { const o = i * V + s * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      }
    }
    eg.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(A.slice(), 3));
    g.setAttribute('aA', new THREE.BufferAttribute(A, 3));
    g.setAttribute('aB', new THREE.BufferAttribute(B, 3));
    g.setAttribute('aTS', new THREE.BufferAttribute(TS, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, this.edgeMaterial());
    m.frustumCulled = false;
    m.layers.set(2);
    mesh.add(m);
    mesh.userData.edge = m;
  }

  removeEdge(mesh) {
    const m = mesh.userData.edge;
    if (!m) return;
    mesh.remove(m); m.geometry.dispose(); mesh.userData.edge = null;
  }

  syncEdges() {
    const e = S_edges(this.S);
    this.allMeshes().forEach((m) => {
      const overlay = (m.layers.mask & 2) !== 0 && (m.layers.mask & 1) === 0;
      const want = e.on && (e.overlay || !overlay);
      if (want && !m.userData.edge) this.buildEdge(m);
      else if (!want && m.userData.edge) this.removeEdge(m);
    });
    const M = this.edgeMaterial(), c = new THREE.Color(e.color);
    M.uniforms.uCol.value.set(c.r, c.g, c.b).multiplyScalar(e.intensity);
    M.uniforms.uOp.value = e.opacity;
    M.uniforms.uSoft.value = e.soft;
    M.uniforms.uFall.value = e.falloff;
    M.uniforms.uCorner.value = e.corner;
    M.uniforms.uTint.value = e.tint;
    M.uniforms.uW.value = e.width * (this.size.h / 1080) * (1.0 + e.soft * 1.5);
    M.uniforms.uRes.value.set(this.size.w, this.size.h);
  }

  allMeshes() { return this.extras.reduce((a, g) => a.concat(g.userData.meshes), this.player.meshes.slice()); }

  setSkinImage(img) {
    const c = normaliseSkin(img);
    const slim = detectSlim(c);
    this.skinTex.image = c;
    this.skinTex.needsUpdate = true;
    this.invalidate();
    return slim;
  }

  setSize(w, h) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    this.size = { w, h };
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.rtScene.setSize(w, h);
    this.rtId.setSize(w, h);
    this.rtBA.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.rtBB.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.FU.uSize.value.set(w, h);
    this.applyProj(this.rcam);
    this.applyProj(this.vcam);
    this.invalidate();
  }

  invalidate() {
    this.dirty = true;
    if (!this.raf) {
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        if (this.dirty) { this.dirty = false; this.render(); }
      });
    }
  }

  activeLights() { return this.S.lights.filter((l) => l.enabled).slice(0, MAXL); }

  /** projection for cam; dutch roll is baked into the projection of the scene camera (keeps picking + gizmo consistent) */
  applyProj(cam) {
    const scene = cam === this.rcam;
    cam.fov = scene ? this.S.view.fov : 50;
    cam.aspect = this.size.w / this.size.h;
    cam.updateProjectionMatrix();
    if (scene && this.S.view.roll) {
      cam.projectionMatrix.multiply(new THREE.Matrix4().makeRotationZ(-THREE.MathUtils.degToRad(this.S.view.roll)));
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    cam.updateMatrixWorld(true);
  }

  withRoll(fn, cam = this.camera) {
    this.applyProj(cam);
    return fn();
  }

  dragLight(light, ndcX, ndcY) {
    this.withRoll(() => {
      const cam = this.camera;
      const fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
      const pos = new THREE.Vector3(light.x, light.y, light.z);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(fwd, pos);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam);
      const hit = new THREE.Vector3();
      if (ray.ray.intersectPlane(plane, hit)) {
        light.x = +hit.x.toFixed(2); light.y = +hit.y.toFixed(2); light.z = +hit.z.toFixed(2);
      }
    });
    this.invalidate();
  }

  syncUniforms(L) {
    const { S, U, FU } = this;
    const amb = new THREE.Color(S.ambient.color);
    U.uAmbient.value.set(amb.r, amb.g, amb.b).multiplyScalar(S.ambient.intensity);
    U.uWrap.value = S.wrap;
    U.uGlowPower.value = S.glowPower;
    U.uBleed.value = S.bleed || 0;
    U.uSmooth.value = S.smooth || 0;
    U.uRimPower.value = S.rimPower;
    U.uViewDep.value = S.viewDep;
    U.uShadowOpacity.value = S.shadow.opacity;
    U.uShadowGrad.value = S.shadow.gradient;
    U.uShadowFade.value = S.shadow.fade;
    U.uShadowSoft.value = S.shadow.soft || 0;
    U.uCount.value = L.length;
    U.uShadowIdx.value = L.findIndex((l) => l.shadow);

    const col = new THREE.Color();
    L.forEach((l, i) => {
      const pos = U.uLPos.value[i].set(l.x, l.y, l.z);
      U.uLDir.value[i].copy(TARGET).sub(pos).normalize();
      col.set(l.color);
      U.uLCol.value[i].set(col.r, col.g, col.b).multiplyScalar(l.intensity);
      const cone = Math.cos(THREE.MathUtils.degToRad(l.cone));
      const inner = Math.max(Math.cos(THREE.MathUtils.degToRad(l.cone * (1 - l.penumbra))), cone + 0.001);
      U.uLPar.value[i].set(TYPES[l.type], l.distance, cone, inner);
      U.uLFx.value[i].set(l.glow, l.inner, l.glowRadius, l.tint);
    });

    const gridOn = S.view.grid && !this._exp;
    this.floorU.uShadowGrad.value = S.shadow.floorGradient;
    this.floorU.uShadowFade.value = S.shadow.floorFade;
    this.floorU.uFloorOpacity.value = S.shadow.floor ? S.shadow.floorOpacity : 0;
    this.floorU.uGridOn.value = gridOn ? 1 : 0;
    const fc = new THREE.Color(S.shadow.color);
    this.floorU.uFloorColor.value.set(fc.r, fc.g, fc.b);
    this.floor.visible = !this._noFloor && (S.shadow.floor || gridOn);
    this.player.root.visible = !S.model.hidePlayer;
    this.player.setSlim(S.model.slim);
    this.player.applyPose(S.pose, S.model, S.offs);

    // line highlight
    const ln = S.line;
    FU.uLineOn.value = ln.on && !this._noLines ? 1 : 0;
    FU.uLineW.value = ln.width * (this.size.h / 1080);
    FU.uLineOpacity.value = ln.opacity;
    FU.uLineTint.value = ln.tint;
    FU.uLineInner.value = ln.inner ? 1 : 0;
    FU.uLineColor.value.copy(srgb(ln.color));
    // background
    const v = S.view;
    FU.uBgMode.value = (this._expTrans || (this.refBehind && !this._exp)) ? 0 : { transparent: 0, solid: 1, gradient: 2 }[v.bgMode];
    FU.uBg1.value.copy(srgb(v.bg1));
    FU.uBg2.value.copy(srgb(v.bg2));
    FU.uBgAngle.value = THREE.MathUtils.degToRad(v.bgAngle);
    // color correction
    const c = S.cc;
    FU.uExposure.value = c.exposure; FU.uContrast.value = c.contrast; FU.uSat.value = c.saturation;
    FU.uGPow.value = S.glowPower; FU.uGBg.value = S.glowBg;
    FU.uVib.value = c.vibrance; FU.uHue.value = THREE.MathUtils.degToRad(c.hue); FU.uTemp.value = c.temp;
    FU.uTintC.value = c.tint; FU.uGamma.value = c.gamma; FU.uVignette.value = c.vignette;
  }

  render() {
    const { renderer: r, scene, S, U, FU } = this;
    const cam = this._exp ? this.rcam : this.camera;
    const L = this.activeLights();
    const cc = S.cam;
    if (this.camera === this.rcam) { this.rcam.position.set(cc.x, cc.y, cc.z); this.controls.target.set(cc.tx, cc.ty, cc.tz); }
    else { this.rcam.position.set(cc.x, cc.y, cc.z); this.rcam.up.set(0, 1, 0); this.rcam.lookAt(cc.tx, cc.ty, cc.tz); }
    this.controls.update();
    this.syncUniforms(L);
    this.syncProxy();
    const MT = new THREE.Vector3(S.model.posX || 0, 0, S.model.posZ || 0).add(TARGET);

    this.withRoll(() => {
      // key light screen direction for line highlights
      const keyL = L.find((l) => l.shadow) || L[0];
      if (S.line.auto && keyL) {
        const vl = new THREE.Vector3(keyL.x, keyL.y, keyL.z).applyMatrix4(cam.matrixWorldInverse);
        const vc = TARGET.clone().applyMatrix4(cam.matrixWorldInverse);
        const d = new THREE.Vector2(vl.x - vc.x, vl.y - vc.y);
        if (d.lengthSq() < 1e-6) d.set(-0.7, 0.7);
        FU.uLineDir.value.copy(d.normalize());
      } else {
        const a = THREE.MathUtils.degToRad(S.line.angle);
        FU.uLineDir.value.set(Math.cos(a), Math.sin(a));
      }
      // gradient glow (screen-space airbrush) per light
      const dT = Math.max(cam.position.distanceTo(TARGET), 0.5), th = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
      let gn = 0;
      L.forEach((l) => {
        if (l.type === 'dir' || !(l.glow > 0) || gn >= MAXL) return;
        const p = new THREE.Vector3(l.x, l.y, l.z).project(cam);
        if (p.z >= 1) return;
        const dm = Math.hypot(l.x - MT.x, l.y - MT.y, l.z - MT.z);
        const w = l.distance > 0 ? Math.pow(Math.max(0, 1 - Math.pow(dm / l.distance, 4)), 2) : 1;
        FU.uGl.value[gn].set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, (l.glowRadius * 0.6) / (th * dT), l.glow * w * Math.min(l.intensity / 1.5, 1.5));
        const hv = srgb(l.color);
        FU.uGD.value[gn] = cam.position.distanceTo(new THREE.Vector3(l.x, l.y, l.z));
        FU.uGC.value[gn].copy(hv).divideScalar(Math.max(hv.x, hv.y, hv.z, 0.001));
        gn++;
      });
      FU.uGN.value = this._floorOnly ? 0 : gn;
      // handle positions
      this.lightScreen = S.lights.map((l) => {
        const p = new THREE.Vector3(l.x, l.y, l.z).project(cam);
        return { id: l.id, x: p.x * 0.5 + 0.5, y: 1 - (p.y * 0.5 + 0.5), vis: p.z < 1 };
      });

      // 1) shadow depth
      const si = U.uShadowIdx.value;
      if (si >= 0 && (S.shadow.opacity > 0 || (S.shadow.floor && S.shadow.floorOpacity > 0))) {
        const l = L[si];
        const lp = new THREE.Vector3(l.x, l.y, l.z);
        const dist = Math.max(lp.distanceTo(MT), 0.5);
        const sc = this.shCam;
        sc.position.copy(lp);
        sc.up.set(Math.abs(lp.clone().sub(MT).normalize().y) > 0.99 ? 1 : 0, Math.abs(lp.clone().sub(MT).normalize().y) > 0.99 ? 0 : 1, 0);
        sc.lookAt(MT);
        sc.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.asin(Math.min(1.9 / dist, 0.97))), 20, 140);
        sc.near = Math.max(0.05, dist - 2.4);
        sc.far = dist + 4;
        sc.updateProjectionMatrix();
        sc.updateMatrixWorld(true);
        U.uShadowMat.value.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);
        U.uShadowNear.value = sc.near;
        U.uShadowFar.value = sc.far;
        U.uShadowOn.value = 1;
        sc.layers.set(0);
        r.setRenderTarget(this.shRT);
        r.clear();
        scene.overrideMaterial = this.depthMat;
        r.render(scene, sc);
        scene.overrideMaterial = null;
      } else {
        U.uShadowOn.value = 0;
      }

      // batch: layer-id pass (every mesh carries its layer id) read back to the CPU
      if (this._grab) {
        const all = this.allMeshes();
        all.forEach((m) => { const u = m.userData.idMat.uniforms.uId; m.userData._oid = u.value; u.value = m.userData.lid || 0; m.material = m.userData.idMat; });
        cam.layers.mask = 0b011;
        r.setRenderTarget(this.rtId);
        r.clear();
        r.render(scene, cam);
        all.forEach((m) => { m.userData.idMat.uniforms.uId.value = m.userData._oid; m.material = m.userData.litMat; });
        const { w, h } = this.size, buf = new Uint16Array(w * h * 4), ids = new Uint8Array(w * h);
        r.readRenderTargetPixels(this.rtId, 0, 0, w, h, buf);
        for (let y = 0; y < h; y++) { const sy = (h - 1 - y) * w; for (let x = 0; x < w; x++) ids[y * w + x] = Math.round(THREE.DataUtils.fromHalfFloat(buf[(sy + x) * 4])); }
        this._ids = ids;
      }

      // 2) part-id + depth pass (line highlights)
      if (S.line.on || FU.uGN.value > 0) {   // also used to hide light halos behind surfaces
        this.allMeshes().forEach((m) => { m.material = m.userData.idMat; });
        cam.layers.mask = 0b011;
        r.setRenderTarget(this.rtId);
        r.clear();
        r.render(scene, cam);
        this.allMeshes().forEach((m) => { m.material = m.userData.litMat; });
      }

      this.syncEdges();
      // batch line layers: hide every edge line, or keep only the ones of one part
      this.allMeshes().forEach((m) => { if (m.userData.edge) m.userData.edge.visible = !this._noLines && (!this._lineMeshes || this._lineMeshes.has(m)); });

      // 3) lit scene
      cam.layers.mask = this._floorOnly ? 0b100 : 0b111;   // floor-only: model hidden, its shadow stays
      r.setRenderTarget(this.rtScene);
      r.clear();
      r.render(scene, cam);
    });

    // bloom: bright-pass -> separable blur x2 (half res)
    FU.uBloom.value = S.bloom.strength;
    FU.uTone.value = S.cc.tone ? 1 : 0;
    if (S.bloom.strength > 0) {
      const bw = this.rtBA.width, bh = this.rtBA.height;
      const rad = S.bloom.radius * (this.size.h / 1080);
      const run = (src, dst, mode, dx, dy) => {
        this.BU.uTex.value = src.texture; this.BU.uMode.value = mode;
        this.BU.uDir.value.set(dx / bw, dy / bh);
        this.BU.uThreshold.value = S.bloom.threshold;
        r.setRenderTarget(dst); r.clear(); r.render(this.blurScene, this.finalCam);
      };
      run(this.rtScene, this.rtBA, 0, 0, 0);
      // several narrow passes (<= ~4 texel taps) = smooth wide glow without dotted/blocky streaks
      [0.6, 1, 1.6, 2.6, 4].forEach((m) => {
        const k = Math.min((rad / 6) * m * 1.2, 6);
        run(this.rtBA, this.rtBB, 1, k, 0);
        run(this.rtBB, this.rtBA, 1, 0, k);
      });
    }

    // 4) composite + line highlights + colour correction
    r.setRenderTarget(null);
    r.clear();
    r.render(this.finalScene, this.finalCam);
    if (!this._exp) {
      this.updateOverlay();
      r.autoClear = false;
      r.clearDepth();
      r.render(this.ov, cam);
      r.autoClear = true;
    }
    if (this.onFrame) this.onFrame(this.lightScreen);
  }

  /** @param {boolean} transparent force an alpha-channel background for this export only (preview bg setting untouched) */
  async exportPNG(W, H, transparent = false, mime = 'image/png') {
    const max = this.renderer.capabilities.maxTextureSize;
    W = Math.min(W, max); H = Math.min(H, max);
    const prev = { ...this.size };
    this._exp = true;
    this._expTrans = !!transparent;
    try {
      this.setSize(W, H);
      this.dirty = false;
      this.render();
      return await new Promise((res) => this.canvas.toBlob(res, mime, 0.95));
    } finally {
      this._exp = false;
      this._expTrans = false;
      this.setSize(prev.w, prev.h);
    }
  }

  /**
   * Render each body part (and added model) on its own, same camera/size, so the layers line up in one frame.
   * per layer (pick(key) -> {on, cut, lines, lineCut}):
   * cut=true     : one full render, every layer keeps only the pixels that are actually visible in it
   *                (hidden parts are cut away, a part poking out through another is kept where it shows).
   * cut=false    : each part rendered alone, nothing cut.
   * lines        : 'merged' (highlight + edge lines baked into the part), 'separate' (part without lines plus a
   *                "<part>_lines" layer that restacks on top of it) or 'off' (no lines at all).
   * lineCut      : for separate lines. true = only what is visible in the full model, false = the whole part's lines.
   * oneLineLayer : stack all separate line layers into a single "lines" image.
   * @returns {Promise<{name:string, blob:Blob}[]>}
   */
  async exportBatch(W, H, { pick = () => ({}), full = true, fullTrans = false, floorLayer = false, oneLineLayer = false, mime = 'image/png', onProgress } = {}) {
    const max = this.renderer.capabilities.maxTextureSize;
    W = Math.min(W, max); H = Math.min(H, max);
    const prev = { ...this.size }, S = this.S;
    const layers = [];
    if (!S.model.hidePlayer) Object.keys(PART_IDS).forEach((n) => layers.push({ key: n, name: n, lid: PART_IDS[n], meshes: this.player.meshes.filter((m) => m.userData.pid === n) }));
    this.extras.forEach((g, i) => layers.push({ key: `m${i}`, name: `model${i + 1}_${String(g.userData.name).replace(/\.bbmodel$/i, '').replace(/[^\p{L}\p{N}._-]+/gu, '_')}`, lid: 10 + i, meshes: g.userData.meshes }));
    layers.forEach((l) => { const o = pick(l.key) || {}; l.on = o.on !== false; l.cut = o.cut !== false; l.lines = o.lines || 'merged'; l.lineCut = o.lineCut !== false; });
    const chosen = layers.filter((l) => l.on);
    // ids must cover every layer (also unchecked ones) so they still occlude
    layers.forEach((l) => l.meshes.forEach((m) => { m.userData.lid = l.lid; }));
    const all = this.allMeshes(), out = [];
    const canvas2d = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d', { willReadFrequently: true })]; };
    const [c2, ctx] = canvas2d();
    const [lc, lctx] = canvas2d();
    const [sc, sctx] = canvas2d();   // combined line layer
    const toBlob = (c) => new Promise((res) => c.toBlob(res, mime, 0.95));
    const push = async (name, c) => { out.push({ name, blob: await toBlob(c) }); };
    const shot = () => {
      this.dirty = false; this.render();
      ctx.clearRect(0, 0, W, H); ctx.drawImage(this.canvas, 0, 0);
      return ctx.getImageData(0, 0, W, H);
    };
    const put = (img) => { ctx.putImageData(img, 0, 0); };
    const masked = (img, ids, lid) => {
      const m = new ImageData(img.data.slice(), W, H);
      for (let i = 0, n = W * H; i < n; i++) if (ids[i] !== lid) m.data[i * 4 + 3] = 0;
      return m;
    };
    const maskData = new Uint8Array(W * H * 4);
    const maskTex = new THREE.DataTexture(maskData, W, H);
    const useMask = (ids, lid) => {
      // ids are stored top-down, textures bottom-up
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) maskData[((H - 1 - y) * W + x) * 4] = ids[y * W + x] === lid ? 255 : 0;
      maskTex.needsUpdate = true;
      this.FU.uPartMask.value = maskTex; this.FU.uUseMask.value = 1;
    };
    let sepCount = 0, step = 0;
    const wantFloor = floorLayer && S.shadow.floor && S.shadow.floorOpacity > 0;
    const total = chosen.length + (full ? 1 : 0) + (wantFloor ? 1 : 0);
    const tick = () => onProgress && onProgress(++step, total);
    const lineLayer = async (l, base, withLines) => {
      const img = new ImageData(unblend(base.data, withLines.data), W, H);
      lctx.putImageData(img, 0, 0);
      sepCount++;
      if (oneLineLayer) sctx.drawImage(lc, 0, 0);
      else await push(`${l.name}_lines`, lc);
    };
    this._exp = true;
    try {
      this.setSize(W, H);
      if (full) { this._expTrans = fullTrans; shot(); await push('full', c2); tick(); }
      if (wantFloor) {
        this._expTrans = true; this._floorOnly = true; this._noLines = true;
        shot(); await push('floor_shadow', c2); tick();
        this._floorOnly = false; this._noLines = false;
      }
      this._expTrans = true;
      this._noFloor = true;

      const cutBody = chosen.filter((l) => l.cut), cutLines = chosen.filter((l) => l.lines === 'separate' && l.lineCut);
      let ids = null, plain = null, lined = null;
      if (cutBody.length || cutLines.length) {
        this._grab = true; this._noLines = true; plain = shot(); this._grab = false; this._noLines = false;
        ids = this._ids;
        if (cutBody.some((l) => l.lines === 'merged')) lined = shot();
      }

      for (const l of chosen) {
        // body of the layer
        if (l.cut) {
          put(masked(l.lines === 'merged' ? lined : plain, ids, l.lid));
        } else {
          all.forEach((m) => { m.visible = l.meshes.includes(m); });
          this._noLines = l.lines !== 'merged';
          shot();
          this._noLines = false;
          all.forEach((m) => { m.visible = true; });
        }
        await push(l.name, c2);

        // its highlight lines on their own
        if (l.lines === 'separate') {
          this._lineMeshes = new Set(l.meshes);
          if (l.lineCut) {
            useMask(ids, l.lid);   // everything stays visible so other parts hide the lines
            await lineLayer(l, plain, shot());
          } else {
            all.forEach((m) => { m.visible = l.meshes.includes(m); });
            this._noLines = true; const base = shot(); this._noLines = false;
            await lineLayer(l, base, shot());
            all.forEach((m) => { m.visible = true; });
          }
          this._lineMeshes = null;
          this.FU.uUseMask.value = 0;
        }
        tick();
      }
      if (oneLineLayer && sepCount) await push('lines', sc);
    } finally {
      all.forEach((m) => { m.visible = true; });
      this._noFloor = false; this._floorOnly = false; this._noLines = false; this._lineMeshes = null;
      this.FU.uUseMask.value = 0; this.FU.uPartMask.value = this.whiteTex;
      maskTex.dispose();
      this._exp = false; this._expTrans = false; this._grab = false;
      this.setSize(prev.w, prev.h);
    }
    return out;
  }

  presetPose(name) { return JSON.parse(JSON.stringify(POSES[name])); }
}
