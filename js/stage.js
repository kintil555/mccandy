import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { Player, POSES, normaliseSkin, detectSlim, makeDefaultSkin } from './player.js';
import { MAXL, LIT_VERT, LIT_FRAG, ID_VERT, ID_FRAG, FLOOR_FRAG, FINAL_VERT, FINAL_FRAG, BLUR_FRAG } from './shaders.js';

const TARGET = new THREE.Vector3(0, 1, 0);
const TYPES = { point: 0, spot: 1, dir: 2 };
const SH_RES = 2048;

const srgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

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
    this.camera = new THREE.PerspectiveCamera(S.view.fov, 16 / 9, 0.05, 100);
    this.camera.position.set(1.5, 1.55, 3.1);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(TARGET);
    this.controls.enablePan = true;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 30;
    this.controls.addEventListener('change', () => this.invalidate());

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
    };

    const litMat = (overlay) => new THREE.ShaderMaterial({
      uniforms: { ...this.U, uCut: { value: overlay ? 1 : 0 } },
      vertexShader: LIT_VERT, fragmentShader: LIT_FRAG,
    });
    const idMat = (overlay, id) => new THREE.ShaderMaterial({
      uniforms: { uMap: this.U.uMap, uCut: { value: overlay ? 1 : 0 }, uId: { value: id } },
      vertexShader: ID_VERT, fragmentShader: ID_FRAG,
    });
    this.player = new Player(litMat, idMat);
    this.scene.add(this.player.root);

    // shadow-catching floor
    this.floorU = {
      ...this.U,
      uFloorColor: { value: new THREE.Vector3() },
      uFloorOpacity: { value: 0.5 },
      uFloorRadius: { value: 6 },
      uShadowOpacityF: { value: 1 },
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

    this.setSize(2, 2);
  }

  prepTex(t) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
  }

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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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

  /** run fn with the camera roll applied (so projections match the render) */
  withRoll(fn) {
    const cam = this.camera;
    cam.fov = this.S.view.fov;
    cam.updateProjectionMatrix();
    const q = cam.quaternion.clone();
    cam.rotateZ(THREE.MathUtils.degToRad(this.S.view.roll));
    cam.updateMatrixWorld(true);
    const out = fn();
    cam.quaternion.copy(q);
    cam.updateMatrixWorld(true);
    return out;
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
    U.uRimPower.value = S.rimPower;
    U.uViewDep.value = S.viewDep;
    U.uShadowOpacity.value = S.shadow.opacity;
    U.uShadowGrad.value = S.shadow.gradient;
    U.uShadowFade.value = S.shadow.fade;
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

    this.floorU.uFloorOpacity.value = S.shadow.floorOpacity;
    const fc = new THREE.Color(S.shadow.color);
    this.floorU.uFloorColor.value.set(fc.r, fc.g, fc.b);
    this.floor.visible = S.shadow.floor;
    this.player.setSlim(S.model.slim);
    this.player.applyPose(S.pose, S.model);

    // line highlight
    const ln = S.line;
    FU.uLineOn.value = ln.on ? 1 : 0;
    FU.uLineW.value = ln.width * (this.size.h / 1080);
    FU.uLineOpacity.value = ln.opacity;
    FU.uLineTint.value = ln.tint;
    FU.uLineInner.value = ln.inner ? 1 : 0;
    FU.uLineColor.value.copy(srgb(ln.color));
    // background
    const v = S.view;
    FU.uBgMode.value = { transparent: 0, solid: 1, gradient: 2 }[v.bgMode];
    FU.uBg1.value.copy(srgb(v.bg1));
    FU.uBg2.value.copy(srgb(v.bg2));
    FU.uBgAngle.value = THREE.MathUtils.degToRad(v.bgAngle);
    // color correction
    const c = S.cc;
    FU.uExposure.value = c.exposure; FU.uContrast.value = c.contrast; FU.uSat.value = c.saturation;
    FU.uVib.value = c.vibrance; FU.uHue.value = THREE.MathUtils.degToRad(c.hue); FU.uTemp.value = c.temp;
    FU.uTintC.value = c.tint; FU.uGamma.value = c.gamma; FU.uVignette.value = c.vignette;
  }

  render() {
    const { renderer: r, scene, camera: cam, S, U, FU } = this;
    const L = this.activeLights();
    this.controls.update();
    this.syncUniforms(L);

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
        const dist = Math.max(lp.distanceTo(TARGET), 0.5);
        const sc = this.shCam;
        sc.position.copy(lp);
        sc.up.set(Math.abs(lp.clone().sub(TARGET).normalize().y) > 0.99 ? 1 : 0, Math.abs(lp.clone().sub(TARGET).normalize().y) > 0.99 ? 0 : 1, 0);
        sc.lookAt(TARGET);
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

      // 2) part-id + depth pass (line highlights)
      if (S.line.on) {
        this.player.meshes.forEach((m) => { m.material = m.userData.idMat; });
        cam.layers.mask = 0b011;
        r.setRenderTarget(this.rtId);
        r.clear();
        r.render(scene, cam);
        this.player.meshes.forEach((m) => { m.material = m.userData.litMat; });
      }

      // 3) lit scene
      cam.layers.mask = 0b111;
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
    if (this.onFrame) this.onFrame(this.lightScreen);
  }

  async exportPNG(W, H) {
    const max = this.renderer.capabilities.maxTextureSize;
    W = Math.min(W, max); H = Math.min(H, max);
    const prev = { ...this.size };
    this.setSize(W, H);
    this.dirty = false;
    this.render();
    const blob = await new Promise((res) => this.canvas.toBlob(res, 'image/png'));
    this.setSize(prev.w, prev.h);
    return blob;
  }

  presetPose(name) { return JSON.parse(JSON.stringify(POSES[name])); }
}
