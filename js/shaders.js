export const MAXL = 6;

const COMMON_VERT = /* glsl */ `
attribute vec2 faceUv;
varying vec3 vWorldPos;
varying vec3 vN;
varying vec2 vUv;
varying vec2 vFace;
varying float vDepth;
void main() {
  vFace = faceUv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  vDepth = length(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const SHADOW_GLSL = /* glsl */ `
uniform sampler2D uShadowMap;
uniform mat4 uShadowMat;
uniform float uShadowNear;
uniform float uShadowFar;
uniform float uShadowOn;
uniform float uShadowGrad;
uniform float uShadowFade;
uniform float uShadowSoft;

float linDepth(float d) {
  float z = d * 2.0 - 1.0;
  return 2.0 * uShadowNear * uShadowFar / (uShadowFar + uShadowNear - z * (uShadowFar - uShadowNear));
}

// 1 = fully shadowed. Optional soft edge (contact-hardening PCF) and a smooth gradient fade with distance from the occluder
float shadowAmount(vec3 wp, vec3 n, float ndl) {
  if (uShadowOn < 0.5) return 0.0;
  vec4 c = uShadowMat * vec4(wp + n * 0.012, 1.0);
  if (c.w <= 0.0) return 0.0;
  vec3 ndc = c.xyz / c.w;
  vec2 suv = ndc.xy * 0.5 + 0.5;
  if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0 || ndc.z > 1.0) return 0.0;
  float bias = 0.03 + 0.03 * (1.0 - clamp(ndl, 0.0, 1.0));
  float occ0 = linDepth(texture2D(uShadowMap, suv).x);
  float diff0 = c.w - occ0;
  float rad = uShadowSoft * 0.014 * clamp((max(diff0, 0.0) - bias) * 2.5 + 0.2, 0.2, 1.0);
  float rot = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;   // per-pixel rotation hides the tap pattern
  float hits = 0.0, dsum = 0.0, cnt = 1.0;
  if (diff0 > bias) { hits = 1.0; dsum = diff0; }
  if (rad > 1e-5) {
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float a = fi * 2.39996 + rot;
      vec2 o = vec2(cos(a), sin(a)) * sqrt((fi + 0.5) / 16.0) * rad;
      float d = c.w - linDepth(texture2D(uShadowMap, suv + o).x);
      cnt += 1.0;
      if (d > bias) { hits += 1.0; dsum += d; }
    }
  }
  if (hits < 0.5) return 0.0;
  float avg = dsum / hits;
  float t = clamp((avg - bias) / max(uShadowFade, 0.001), 0.0, 1.0);
  float fade = 1.0 - uShadowGrad * (t * t * (3.0 - 2.0 * t));
  return (hits / cnt) * fade;
}
`;

export const LIT_FRAG = /* glsl */ `
precision highp float;
#define MAXL ${MAXL}
uniform sampler2D uMap;
uniform float uCut;
uniform vec3 uAmbient;
uniform float uWrap;
uniform float uGlowPower;
uniform float uRimPower;
uniform float uViewDep;
uniform float uBleed;   // back-light bleed (light through the form), 0 = off
uniform float uSmooth;  // round the box normals towards the edges so faces blend into each other
uniform float uShadowOpacity;
uniform int uCount;
uniform int uShadowIdx;
uniform vec3 uLPos[MAXL];
uniform vec3 uLCol[MAXL];
uniform vec3 uLDir[MAXL];
uniform vec4 uLPar[MAXL];  // type(0 point,1 spot,2 dir), distance, coneCos, innerCos
uniform vec4 uLFx[MAXL];   // gradient glow, inner glow, glow radius, diffuse tint
varying vec3 vWorldPos;
varying vec3 vN;
varying vec2 vUv;
varying vec2 vFace;
${SHADOW_GLSL}
void main() {
  vec4 tex = texture2D(uMap, vUv);
  if (uCut > 0.5) { if (tex.a < 0.5) discard; } else { tex.a = 1.0; }
  vec3 albedo = tex.rgb;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 Ng = N;   // geometric normal (shadow bias)
  if (uSmooth > 0.0) {
    // tilt the normal outwards across each face (centre = flat, edge = towards the neighbour face) so the lit/unlit
    // transition between two faces is a gradient instead of a hard step. Tangent frame from screen derivatives.
    vec3 dp1 = dFdx(vWorldPos), dp2 = dFdy(vWorldPos);
    vec2 du1 = dFdx(vFace), du2 = dFdy(vFace);
    vec3 dp2p = cross(dp2, Ng), dp1p = cross(Ng, dp1);
    vec3 T = dp2p * du1.x + dp1p * du2.x;
    vec3 B = dp2p * du1.y + dp1p * du2.y;
    float tl = length(T), bl = length(B);
    if (tl > 1e-12 && bl > 1e-12) {
      vec2 fc = clamp(vFace, 0.0, 1.0) * 2.0 - 1.0;
      N = normalize(Ng + uSmooth * (T / tl * fc.x + B / bl * fc.y));
    }
  }
  vec3 V = normalize(cameraPosition - vWorldPos);

  float al = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  // saturated albedo: shadow side / subsurface keep rich hue instead of going grey (Blender look)
  vec3 satA = max(mix(vec3(al), albedo, 1.25), 0.0);
  float NdV = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - NdV, 3.0);

  // world-style hemisphere ambient: sky from above, darker bounce from below
  vec3 col = satA * uAmbient * (0.6 + 0.4 * N.y);
  const float ROUGH = 0.55;

  float sh = 0.0;
  bool haveSh = (uShadowIdx >= 0) && uShadowOn > 0.5;
  for (int i = 0; i < MAXL; i++) {
    if (i >= uCount) break;
    int type = int(uLPar[i].x + 0.5);
    vec3 toL = uLPos[i] - vWorldPos;
    float d = length(toL);
    vec3 L = (type == 2) ? -uLDir[i] : toL / max(d, 1e-4);
    float dist = uLPar[i].y;
    float att = 1.0;
    float cone = 1.0;
    if (type != 2 && dist > 0.0) {
      float r = d / dist;
      float win = pow(clamp(1.0 - r * r * r * r, 0.0, 1.0), 2.0);
      att = win * 1.15 / (1.0 + 1.5 * r * r);   // soft inverse-square inside a smooth range window
    }
    if (type == 1) cone = smoothstep(uLPar[i].z, uLPar[i].w, dot(-L, uLDir[i]));
    att *= cone;

    float raw = dot(N, L);
    float ndl = clamp((raw + uWrap) / (1.0 + uWrap), 0.0, 1.0);
    ndl = mix(ndl, ndl * ndl * (3.0 - 2.0 * ndl), 0.5);
    float lit = 1.0;
    if (haveSh && i == uShadowIdx) {
      if (sh == 0.0) sh = shadowAmount(vWorldPos, Ng, dot(Ng, L)) * smoothstep(-0.05, 0.35, dot(Ng, L));   // no double-darkening / hard cast edge on faces already turning away
      lit = 1.0 - uShadowOpacity * sh;
    }
    float lmax = max(uLCol[i].r, max(uLCol[i].g, uLCol[i].b));
    vec3 dcol = mix(vec3(lmax), uLCol[i], uLFx[i].w);
    vec3 hue = uLCol[i] / max(lmax, 0.001);
    vec3 lc = dcol * att * lit;

    // diffuse
    col += albedo * lc * ndl;

    // GGX specular (Principled BSDF, F0 0.04, roughness 0.55): soft sheen on faces turned toward the light
    float NdL = clamp(raw, 0.0, 1.0);
    if (NdL > 0.0) {
      vec3 H = normalize(L + V);
      float NdH = clamp(dot(N, H), 0.0, 1.0);
      float VdH = clamp(dot(V, H), 0.0, 1.0);
      float a2 = pow(ROUGH, 4.0);
      float dd = NdH * NdH * (a2 - 1.0) + 1.0;
      float D = a2 / (3.14159 * dd * dd);
      float k = (ROUGH + 1.0) * (ROUGH + 1.0) / 8.0;
      float G = (NdL / (NdL * (1.0 - k) + k)) * (NdV / (NdV * (1.0 - k) + k));
      float F = 0.04 + 0.96 * pow(1.0 - VdH, 5.0);
      col += min(D * G * F / max(4.0 * NdV, 0.05), 1.5) * lc * 0.5;
    }

    // subsurface (fast, additive, albedo-tinted - no screen-blend halos)
    // 1) terminator warmth: saturated band where light turns into shadow
    float tw = exp(-pow(raw / 0.3, 2.0)) * (1.0 - 0.5 * ndl);
    col += satA * satA * lc * tw * uLFx[i].y * 0.2;
    // 2) back-transmission: light behind the form bleeds through toward the camera, strongest at grazing angles
    vec3 Hh = normalize(L + N * 0.35);
    float trans = pow(clamp(dot(V, -Hh), 0.0, 1.0), uRimPower * 0.5 + 0.5);
    float edge = mix(1.0, fres, uViewDep);
    float back = smoothstep(0.05, -0.3, raw);   // only light that is really behind the surface can bleed through
    col += uBleed * satA * hue * min(lmax, 1.5) * att * lit * mix(att, 1.0, 0.25) * trans * back * edge * uLFx[i].y * 0.4;
  }
  gl_FragColor = vec4(col, 1.0);
}`;


export const LIT_VERT = COMMON_VERT;

export const ID_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uCut;
uniform float uId;
varying vec2 vUv;
varying float vDepth;
void main() {
  if (uCut > 0.5) { if (texture2D(uMap, vUv).a < 0.5) discard; }
  gl_FragColor = vec4(uId, 0.0, 0.0, vDepth);
}`;

export const ID_VERT = COMMON_VERT;

export const FLOOR_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uFloorColor;
uniform float uFloorOpacity;
uniform float uFloorRadius;
uniform float uShadowOpacityF;
uniform float uGridOn;
varying vec3 vWorldPos;
varying vec3 vN;
${SHADOW_GLSL}
float lineMask(vec2 c, vec2 w, float cell) {
  vec2 g = abs(fract(c / cell - 0.5) - 0.5) / max(w / cell, vec2(1e-4));
  return 1.0 - min(min(g.x, g.y), 1.0);
}
void main() {
  float s = shadowAmount(vWorldPos, vec3(0.0, 1.0, 0.0), 1.0);
  float edge = 1.0 - smoothstep(uFloorRadius * 0.55, uFloorRadius, length(vWorldPos.xz));
  float sa = s * uFloorOpacity * edge;
  vec3 sc = uFloorColor * sa;
  float ga = 0.0;
  vec3 gc = vec3(0.6, 0.64, 0.78);
  if (uGridOn > 0.5) {
    vec2 c = vWorldPos.xz;
    vec2 w = fwidth(c);
    float fade = 1.0 - smoothstep(uFloorRadius * 0.45, uFloorRadius * 1.15, length(c));
    float far = 1.0 - clamp(max(w.x, w.y) * 1.2, 0.0, 1.0);   // kills moire at grazing angles
    float minor = lineMask(c, w, 1.0) * 0.14 * far;
    float major = lineMask(c, w, 5.0) * 0.3;
    ga = max(minor, major) * fade;
    float ax = (1.0 - min(abs(c.y) / max(w.y, 1e-4), 1.0)) * fade;   // X axis (red)
    float az = (1.0 - min(abs(c.x) / max(w.x, 1e-4), 1.0)) * fade;   // Z axis (blue)
    gc = mix(gc, vec3(0.9, 0.1, 0.2), ax);
    gc = mix(gc, vec3(0.1, 0.35, 1.0), az);
    ga = max(ga, max(ax, az) * 0.75);
  }
  gl_FragColor = vec4(gc * ga + sc * (1.0 - ga), ga + sa * (1.0 - ga));
}`;

export const FINAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const FINAL_FRAG = /* glsl */ `
precision highp float;
#define MAXL ${MAXL}
uniform sampler2D uScene;
uniform sampler2D uId;
uniform sampler2D uBloomTex;
uniform float uBloom;
uniform float uTone;
uniform vec2 uSize;
// line highlights
uniform float uLineOn, uLineW, uLineOpacity, uLineTint, uLineInner;
uniform vec3 uLineColor;
uniform vec2 uLineDir;
uniform sampler2D uPartMask;   // batch: restrict line highlights to one part (r = 1 inside)
uniform float uUseMask;
// background
uniform float uBgMode, uBgAngle;
uniform vec3 uBg1, uBg2;
// color correction
uniform float uExposure, uContrast, uSat, uVib, uHue, uTemp, uTintC, uGamma, uVignette;
// airbrush gradient glow: per light (uv.xy, radius in screen heights, strength) + light hue
uniform int uGN;
uniform vec4 uGl[MAXL];
uniform vec3 uGC[MAXL];
uniform float uGD[MAXL];   // camera distance of each glow light
uniform float uGPow, uGBg;
varying vec2 vUv;

float airbrush(int i, vec2 uv) {
  vec2 d = (uv - uGl[i].xy) * vec2(uSize.x / uSize.y, 1.0);
  float t = clamp(1.0 - length(d) / max(uGl[i].z, 1e-3), 0.0, 1.0);
  return pow(t * t * (3.0 - 2.0 * t), uGPow) * uGl[i].w;
}

// Khronos PBR Neutral tone mapper (from three.js r170, MIT): 1:1 colour below ~0.76, hue-preserving highlight compression
vec3 neutralTone(vec3 color) {
  const float StartCompression = 0.8 - 0.04;
  const float Desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < StartCompression) return color;
  float d = 1.0 - StartCompression;
  float newPeak = 1.0 - d * d / (peak + d - StartCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (Desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

vec3 shoulder(vec3 c) {
  c = max(c, 0.0);
  if (uTone > 0.5) return neutralTone(c);
  return c;
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float lineAt(vec2 uv, vec2 off) {
  vec4 ip = texture2D(uId, uv);
  if (ip.r < 0.5) return 0.0;
  if (uUseMask > 0.5 && texture2D(uPartMask, uv).r < 0.5) return 0.0;
  vec4 nb = texture2D(uId, uv + off);
  if (nb.r < 0.5) return 1.0;
  if (uLineInner > 0.5 && abs(nb.r - ip.r) > 0.5 && nb.a > ip.a + 0.05) return 1.0;
  return 0.0;
}

vec3 hueRot(vec3 c, float a) {
  const mat3 toYIQ = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
  const mat3 toRGB = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
  vec3 y = toYIQ * c;
  float cs = cos(a), sn = sin(a);
  y.yz = vec2(y.y * cs - y.z * sn, y.y * sn + y.z * cs);
  return toRGB * y;
}

vec3 grade(vec3 c, vec2 uv) {
  c *= exp2(uExposure);
  c *= vec3(1.0 + uTemp * 0.18 + uTintC * 0.06, 1.0 - uTintC * 0.16, 1.0 - uTemp * 0.18 + uTintC * 0.06);
  c = (c - 0.5) * uContrast + 0.5;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  c = mix(vec3(l), c, 1.0 + uVib * (1.0 - (mx - mn)));
  c = hueRot(c, uHue);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / max(uGamma, 0.01)));
  vec2 q = (uv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.35, 1.15, length(q) * 1.25);
  return clamp(c, 0.0, 1.0);
}

void main() {
  vec4 s = texture2D(uScene, vUv);
  if (uBloom > 0.0) {
    vec4 b = texture2D(uBloomTex, vUv);
    s.rgb += b.rgb * uBloom;
    s.a += b.a * uBloom;
  }
  float a = clamp(s.a, 0.0, 1.0);
  vec3 c = a > 0.001 ? s.rgb / a : vec3(0.0);
  c = toSrgb(shoulder(max(c, 0.0)));

  // gradient glow = soft airbrush layer, screen-blended and tinted by the surface colour (like the paint-app workflow)
  vec3 gKeep = vec3(1.0), bKeep = vec3(1.0);
  vec3 pGl = vec3(0.0); float aGl = 0.0;   // background glow as premultiplied 'over' layer (transparent export)
  for (int i = 0; i < MAXL; i++) {
    if (i >= uGN) break;
    float g = airbrush(i, vUv);
    if (g <= 0.0) continue;
    vec4 idp = texture2D(uId, vUv);
    float gOcc = 1.0;
    if (idp.r > 0.5) gOcc = smoothstep(-0.05, 0.25, idp.a - uGD[i]);   // surface in front of the light hides its halo
    float m = max(c.r, max(c.g, c.b));
    vec3 tint = uGC[i] * mix(vec3(1.0), c / max(m, 0.08), 0.55);
    gKeep *= 1.0 - clamp(tint * g * gOcc * (0.35 + 0.65 * sqrt(m)) * 0.7, 0.0, 0.95);
    bKeep *= 1.0 - clamp(uGC[i] * g * uGBg * 0.6, 0.0, 0.95);
    float k = clamp(g * uGBg * 0.6, 0.0, 0.95);
    pGl = pGl * (1.0 - k) + uGC[i] * k;
    aGl = aGl + (1.0 - aGl) * k;
  }
  c = 1.0 - (1.0 - c) * gKeep;

  if (uLineOn > 0.5 && a > 0.001) {
    vec2 off = uLineDir * uLineW / uSize;
    vec2 px = 1.0 / uSize;
    float m = 0.0;
    m += lineAt(vUv + px * vec2(-0.25, -0.25), off);
    m += lineAt(vUv + px * vec2( 0.25, -0.25), off);
    m += lineAt(vUv + px * vec2(-0.25,  0.25), off);
    m += lineAt(vUv + px * vec2( 0.25,  0.25), off);
    m *= 0.25;
    vec3 hue = c / max(max(c.r, max(c.g, c.b)), 0.001);
    c += uLineColor * mix(vec3(1.0), hue, uLineTint) * m * uLineOpacity;
    c = clamp(c, 0.0, 1.0);
  }

  vec4 outc;
  if (uBgMode < 0.5) {
    vec3 gc = aGl > 0.001 ? pGl / aGl : vec3(0.0);
    float ga = aGl * (1.0 - a);
    outc = vec4(grade(c, vUv) * a + grade(gc, vUv) * ga, a + ga);
  } else {
    vec3 bg = uBg1;
    if (uBgMode > 1.5) {
      vec2 dir = vec2(cos(uBgAngle), sin(uBgAngle));
      float t = clamp(dot(vUv - 0.5, dir) / (abs(dir.x) + abs(dir.y)) + 0.5, 0.0, 1.0);
      bg = mix(uBg1, uBg2, t);
    }
    bg = 1.0 - (1.0 - bg) * bKeep;
    outc = vec4(grade(mix(bg, c, a), vUv), 1.0);
  }
  gl_FragColor = outc;
}`;

export const BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDir;      // texel step * radius
uniform float uMode;    // 0 = bright extract, 1 = blur
uniform float uThreshold;
varying vec2 vUv;
void main() {
  if (uMode < 0.5) {
    vec4 c = texture2D(uTex, vUv);
    vec3 rgb = c.a > 0.001 ? c.rgb / c.a : vec3(0.0);
    float l = max(rgb.r, max(rgb.g, rgb.b));
    float k = smoothstep(uThreshold, uThreshold + 0.5, l);
    gl_FragColor = vec4(c.rgb * k, c.a * k);
    return;
  }
  vec4 sum = texture2D(uTex, vUv) * 0.227027;
  sum += (texture2D(uTex, vUv + uDir * 1.3846) + texture2D(uTex, vUv - uDir * 1.3846)) * 0.316216;
  sum += (texture2D(uTex, vUv + uDir * 3.2308) + texture2D(uTex, vUv - uDir * 3.2308)) * 0.070270;
  gl_FragColor = sum;
}`;
