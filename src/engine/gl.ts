// Puts the layers of one frame together on the graphics card: place, size, turn,
// opacity, colour, blurred background.

import type { Beauty, Color } from '../shared/model'
import { beautyOn, faceNumbers, pretty, type Face } from './face'
import { isPlanes, type Planes } from './frames'
import { active, BASIC, curveKey, curveTable, FILM, graded, hasCurves, hasLog, hasWheels, LOCAL, logWheels, lutOf, ROWS, SIZE, wheels } from './grade'

const VS = `#version 300 es
in vec2 p; out vec2 uv;
uniform vec2 pic, at, size; uniform float rot; uniform bool flip;
void main() {
  uv = p * 0.5 + 0.5; if (!flip) uv.y = 1.0 - uv.y;
  vec2 d = p * size * 0.5; float c = cos(rot), s = sin(rot);
  d = vec2(d.x * c + d.y * s, -d.x * s + d.y * c);
  vec2 q = (vec2(at.x, -at.y) + d) / (pic * 0.5);
  gl_Position = vec4(q, 0.0, 1.0);
}`
const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform float alpha, blur; uniform vec2 crop;
uniform float exposure, contrast, saturation, temperature, tint, highlights, shadows, vignette;
uniform float vibrance, whites, blacks, lightsense, sharpen, clarity, fade, clarLod; uniform vec2 texel;
uniform bool hasLog; uniform vec3 logS, logM, logH, logO;
uniform bool grade, raw, showMask, flip;
uniform float split; uniform vec2 size;
uniform float grain, grainSize, halation, haloLod, seed;
uniform bool hasMatch, hasWheels, hasCurves;
uniform vec3 mGain, mAdd, lift, gammaE, gainV, offsetV;
uniform sampler2D curves;
uniform highp sampler3D lut; uniform float lutMix, lutN;
uniform int localOn; uniform bool useKey, useShape, invert, shapeRect;
uniform vec4 keyA, keyB, shapeA, shapeB; uniform vec3 localA, localB;
uniform bool face;
uniform sampler2D mask;
uniform float aspect, slim, chin, eyes, nose, mouth, smoothing, white;
uniform vec2 mid, right, up, noseAt, mouthAt; uniform vec3 half_, skin; uniform vec4 eyesAt, box; uniform float eye, mouthW;
uniform vec4 browsAt; uniform vec2 topAt; uniform bool skinOn;
// the shape: small, narrow, cheekbone, jawbone | jawline, vface, short, lower | middle, upper, hairline | eye distance, height, corner, tilt
uniform vec4 fA, fB, fC, fE;
// wing, tip, length of the nose, mouth height | smile, brow height, distance, tilt
uniform vec4 fN, fM;
// even, spots, lines, circles | plump, clear, tone, bright eyes | lips, blush, contour, highlight
uniform vec4 sA, sB, mk; uniform vec3 toneC, lipC, blushC, contourC;
const vec3 L = vec3(0.2126, 0.7152, 0.0722);
/** 0 at a, 1 at b, smooth; a may be above b */
float ramp(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
/** 1 at c, 0 from r on (r: across and along the face); in heights */
float near(vec2 x, vec2 c, vec2 r) {
  vec2 d = x - c; float a = dot(d, right) / r.x, b = dot(d, up) / r.y; float q = a * a + b * b;
  return q >= 1.0 ? 0.0 : (1.0 - q) * (1.0 - q);
}
// larger (or smaller) around a point, untouched from r on
vec2 grow(vec2 x, vec2 c, vec2 r, float k) { return x - (x - c) * k * near(x, c, r); }
// what is around c moves by "by"
vec2 shift(vec2 x, vec2 c, vec2 r, vec2 by) { return x - by * near(x, c, r); }
// wider (or narrower) across the face only
vec2 widen(vec2 x, vec2 c, vec2 r, float k) { return x - right * dot(x - c, right) * k * near(x, c, r); }
// turned round c
vec2 turn(vec2 x, vec2 c, vec2 r, float a) {
  float w = near(x, c, r) * a; vec2 d = x - c; float cs = cos(w), sn = sin(w);
  return c + vec2(d.x * cs - d.y * sn, d.x * sn + d.y * cs);
}
/** where in the source the dot that ends up at u comes from */
vec2 reshape(vec2 u) {
  vec2 A = vec2(aspect, 1.0);
  vec2 x = u * A;
  vec2 M = mid * A, eL = eyesAt.xy * A, eR = eyesAt.zw * A, bL = browsAt.xy * A, bR = browsAt.zw * A;
  // +1 for the eye and brow on the side "right" points to
  float gL = sign(dot(eL - M, right) + 1e-6), gR = -gL;
  vec2 er = vec2(eye * 2.1, eye * 1.9);
  // eyes: where they are, then their shape
  x = shift(x, eL, er * 1.15, right * gL * fE.x * eye * 0.32 + up * fE.y * eye * 0.28);
  x = shift(x, eR, er * 1.15, right * gR * fE.x * eye * 0.32 + up * fE.y * eye * 0.28);
  x = turn(x, eL, er, gL * fE.w * 0.16);
  x = turn(x, eR, er, gR * fE.w * 0.16);
  x = widen(x, eL, er, fE.z * 0.22);
  x = widen(x, eR, er, fE.z * 0.22);
  x = grow(x, eL, er, eyes * 0.40);
  x = grow(x, eR, er, eyes * 0.40);
  // brows
  vec2 br = vec2(eye * 2.3, eye * 1.5);
  x = shift(x, bL, br, up * fM.y * eye * 0.3 + right * gL * fM.z * eye * 0.3);
  x = shift(x, bR, br, up * fM.y * eye * 0.3 + right * gR * fM.z * eye * 0.3);
  x = turn(x, bL, br, gL * fM.w * 0.14);
  x = turn(x, bR, br, gR * fM.w * 0.14);
  // mouth: where, smile, size
  vec2 mo = mouthAt * A;
  x = shift(x, mo, vec2(mouthW * 1.9, mouthW * 1.5), up * fN.w * mouthW * 0.22);
  x = shift(x, mo + right * mouthW, vec2(mouthW * 0.7, mouthW * 0.6), up * fM.x * mouthW * 0.16);
  x = shift(x, mo - right * mouthW, vec2(mouthW * 0.7, mouthW * 0.6), up * fM.x * mouthW * 0.16);
  x = grow(x, mo, vec2(mouthW * 1.9, mouthW * 1.4), mouth * 0.34);
  // nose: sideways all of it, the wings, the tip, longer
  vec2 no = noseAt * A;
  vec2 n = x - no; float s = dot(n, right); float t = dot(n, up);
  float q = pow(s / (eye * 1.9), 2.0) + pow((t - eye * 0.5) / (eye * 2.6), 2.0);
  if (q < 1.0) x += right * s * nose * 0.45 * (1.0 - q) * (1.0 - q);
  x = widen(x, no - up * eye * 0.1, vec2(eye * 1.8, eye * 0.9), -fN.x * 0.45);
  x = grow(x, no, vec2(eye * 1.1, eye * 1.0), fN.y * 0.55);
  x = shift(x, no, vec2(eye * 1.7, eye * 2.3), -up * fN.z * eye * 0.32);
  // the face: measured from the cheeks, in halves of its height
  vec2 d = x - M; s = dot(d, right); t = dot(d, up) / half_.z;
  float a = abs(s) / (s < 0.0 ? half_.x : half_.y);
  float tn = dot(no - M, up) / half_.z, tb = dot((bL + bR) * 0.5 - M, up) / half_.z, tt = max(tb + 0.3, dot(topAt * A - M, up) / half_.z);
  float side = 1.0 - smoothstep(0.85, 2.0, a);
  float under = 1.0 - smoothstep(0.95, 1.75, -t);
  float part = ramp(0.55, -0.35, t) * under;
  x += right * s * slim * 0.30 * side * part;
  x += right * s * fA.y * 0.18 * side * ramp(tt + 0.4, tt - 0.1, t) * under;
  x += right * s * fA.z * 0.26 * side * exp(-pow((t - 0.1) / 0.35, 2.0)) * smoothstep(0.4, 0.85, a);
  x += right * s * fA.w * 0.26 * side * exp(-pow((t + 0.6) / 0.3, 2.0)) * smoothstep(0.4, 0.85, a);
  x += right * s * fB.x * 0.2 * side * exp(-pow((t + 0.85) / 0.22, 2.0)) * smoothstep(0.25, 0.7, a);
  x += right * s * fB.y * 0.32 * side * ramp(0.1, -0.9, t) * under;
  float mid_ = 1.0 - smoothstep(0.7, 1.5, a);
  float low = smoothstep(0.35, 1.0, -t) * (1.0 - smoothstep(1.0, 2.0, -t)) * (1.0 - smoothstep(0.35, 1.3, a));
  x += up * half_.z * chin * 0.22 * low;
  x -= up * half_.z * fB.z * 0.18 * ramp(0.35, -1.0, t) * under * mid_;
  x += up * half_.z * fB.w * 0.14 * ramp(tn, -1.0, t) * under * mid_;
  x += up * half_.z * fC.x * 0.08 * ramp(tb, tn, t) * under * mid_;
  x -= up * half_.z * fC.y * 0.12 * ramp(tb, tt, t) * (1.0 - ramp(tt, tt + 0.6, t)) * mid_;
  x += up * half_.z * fC.z * 0.1 * exp(-pow((t - tt) / 0.3, 2.0)) * mid_;
  // smaller: all of it towards the middle
  float r2 = length(vec2(a, t < 0.0 ? t : t / max(tt, 0.5)));
  x = M + (x - M) * (1.0 + fA.x * 0.1 * (1.0 - smoothstep(0.9, 1.7, r2)));
  return x / A;
}
/** 1 in the middle of an oval round c, in heights */
float spot(vec2 x, vec2 c, vec2 r) { vec2 d = x - c; float a = dot(d, right) / r.x, b = dot(d, up) / r.y; return exp(-(a * a + b * b) * 2.0); }
/** the colour col with the lightness of c */
vec3 tinted(vec3 c, vec3 col) { return col * clamp(dot(c, L) / max(dot(col, L), 0.05), 0.0, 3.0); }
vec3 skinned(vec3 c, vec2 u) {
  vec2 m = (u - box.xy) / box.zw;
  if (m.x <= 0.0 || m.y <= 0.0 || m.x >= 1.0 || m.y >= 1.0) return c;
  // only what has the colour of the cheeks: not the hair, a hat or glasses
  float ls = dot(skin, L); float lc = dot(c, L);
  vec3 tone = c / max(lc, 0.04) - skin / max(ls, 0.04);
  vec3 msk = texture(mask, m).rgb; vec2 where = msk.rg; float lit = smoothstep(0.25, 0.6, lc / max(ls, 0.04));
  float k = where.r * exp(-dot(tone, tone) * 2.2) * lit;
  // outside the face a wall may be nearly as warm: be strict
  float wide = max(k, where.g * exp(-dot(tone, tone) * 45.0) * lit);
  if (wide < 0.004 && msk.b < 0.004) return c;
  vec2 A = vec2(aspect, 1.0); vec2 X = u * A; vec2 M = mid * A;
  vec2 eL = eyesAt.xy * A, eR = eyesAt.zw * A, no = noseAt * A, mo = mouthAt * A;
  vec3 r = c;
  if (k > 0.004 && (smoothing > 0.0 || sA.x > 0.0 || sA.y > 0.0 || sA.z > 0.0 || sB.y > 0.0)) {
    vec3 sum = c; float n = 1.0;
    vec2 R = vec2((half_.x + half_.y) / aspect, half_.x + half_.y) * 0.045;
    for (int i = 0; i < 28; i++) {
      float f = (float(i) + 0.5) / 28.0; float a = float(i) * 2.39996;
      vec3 s = texture(tex, u + vec2(cos(a), sin(a)) * sqrt(f) * R).rgb;
      vec3 e = s - c; float w = exp(-dot(e, e) * mix(130.0, 50.0, max(smoothing, sA.y))) * (1.0 - 0.6 * f);
      sum += s * w; n += w;
    }
    vec3 flat_ = sum / n;
    // spots: what is darker than around it
    r = mix(r, flat_, k * sA.y * clamp(dot(flat_ - c, L) * 14.0, 0.0, 1.0));
    // a little of the fine detail stays, or it looks like plastic
    r = mix(r, flat_ + (r - flat_) * 0.18, k * smoothing);
    // one colour: the colour around it, with its own lightness
    r = mix(r, tinted(r, flat_), k * sA.x * 0.8);
    // the lines from the wings of the nose to the corners of the mouth
    float ln = 0.0;
    for (int i = 0; i < 5; i++) {
      float f = float(i) / 4.0;
      ln = max(ln, spot(X, mix(no + right * eye * 1.25, mo + right * mouthW * 1.2, f) - up * eye * 0.15, vec2(eye * 0.55, eye * 0.7)));
      ln = max(ln, spot(X, mix(no - right * eye * 1.25, mo - right * mouthW * 1.2, f) - up * eye * 0.15, vec2(eye * 0.55, eye * 0.7)));
    }
    r = mix(r, flat_ * 1.02, k * sA.z * ln);
    r += (c - flat_) * sB.y * 1.2 * k;
  }
  float face_ = max(where.r, 0.0);
  // dark circles under the eyes
  float uc = spot(X, eL - up * eye * 1.15, vec2(eye * 1.5, eye * 0.6)) + spot(X, eR - up * eye * 1.15, vec2(eye * 1.5, eye * 0.6));
  r = mix(r, tinted(r, skin) * 1.13 + 0.01, face_ * sA.w * min(uc, 1.0) * 0.8);
  // eyes: brighter and clearer
  float ey = near(X, eL, vec2(eye * 1.25, eye * 0.75)) + near(X, eR, vec2(eye * 1.25, eye * 0.75));
  r = mix(r, (r - 0.4) * 1.3 + 0.47, sB.w * min(ey, 1.0) * (1.0 - where.r));
  float lc0 = dot(r, L);
  // fuller: light on the apples of the cheeks and the forehead
  vec2 hl = vec2(half_.x, half_.y);
  vec2 cL = M - right * half_.x * 0.5 - up * half_.z * 0.15, cR = M + right * half_.y * 0.5 - up * half_.z * 0.15;
  float apples = spot(X, cL, vec2(half_.x * 0.3, half_.z * 0.25)) + spot(X, cR, vec2(half_.y * 0.3, half_.z * 0.25));
  float brow_ = spot(X, M + up * half_.z * 0.95, vec2((hl.x + hl.y) * 0.35, half_.z * 0.3));
  r += (1.0 - r) * face_ * sB.x * min(apples + brow_, 1.0) * 0.14;
  float lift = wide * white;
  r = mix(r, 1.0 - (1.0 - r) * (1.0 - r * 0.55), lift * 0.75);
  r = mix(r, vec3(dot(r, L)), lift * 0.12);
  // skin colour
  r = mix(r, tinted(r, toneC), k * sB.z * 0.4);
  // make-up
  r = mix(r, mix(tinted(r, lipC), lipC * (0.45 + lc0), 0.35), msk.b * mk.x * 0.85);
  float bl = spot(X, cL + up * half_.z * 0.05, vec2(half_.x * 0.45, half_.z * 0.34)) + spot(X, cR + up * half_.z * 0.05, vec2(half_.y * 0.45, half_.z * 0.34));
  r = mix(r, r * mix(vec3(1.0), blushC / max(max(blushC.r, blushC.g), max(blushC.b, 0.01)), 0.6), face_ * mk.y * min(bl, 1.0) * 0.6);
  float co = spot(X, M - right * half_.x * 0.9 - up * half_.z * 0.3, vec2(half_.x * 0.32, half_.z * 0.5)) + spot(X, M + right * half_.y * 0.9 - up * half_.z * 0.3, vec2(half_.y * 0.32, half_.z * 0.5))
    + spot(X, no - right * eye * 0.9 + up * eye * 0.9, vec2(eye * 0.35, eye * 1.4)) + spot(X, no + right * eye * 0.9 + up * eye * 0.9, vec2(eye * 0.35, eye * 1.4));
  r = mix(r, r * mix(vec3(1.0), contourC * 1.25, 0.7), face_ * mk.z * min(co, 1.0) * 0.35);
  float hi = spot(X, mix(no, M + up * half_.z * 0.3, 0.5), vec2(eye * 0.35, half_.z * 0.35)) + spot(X, M + up * half_.z * 0.95, vec2(eye * 0.8, half_.z * 0.2))
    + spot(X, M - up * half_.z * 0.92, vec2(eye * 0.6, half_.z * 0.12)) + spot(X, cL + up * half_.z * 0.2, vec2(half_.x * 0.22, half_.z * 0.1)) + spot(X, cR + up * half_.z * 0.2, vec2(half_.y * 0.22, half_.z * 0.1));
  r += (1.0 - r) * face_ * mk.w * min(hi, 1.0) * 0.3;
  return r;
}
vec3 toHsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-6)), d / (q.x + 1e-6), q.x);
}
vec3 toRgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
vec3 warm(vec3 r, float e, float t, float n) {
  r = pow(max(r, 0.0), vec3(2.2)) * exp2(e * 1.5);
  r *= vec3(1.0 + t * 0.28, 1.0 + t * 0.02 - n * 0.16, 1.0 - t * 0.28);
  return pow(r, vec3(1.0 / 2.2));
}
/** 0..1: how much of this dot the local correction takes */
float picked(vec3 src) {
  float m = 1.0;
  if (useKey) {
    vec3 h = toHsv(clamp(src, 0.0, 1.0));
    float l = (max(max(src.r, src.g), src.b) + min(min(src.r, src.g), src.b)) * 0.5;
    float sw = max(0.01, keyA.z * 0.15);
    float dh = abs(fract(h.x - keyA.x + 0.5) - 0.5);
    m *= 1.0 - smoothstep(keyA.y, keyA.y + sw, dh);
    m *= smoothstep(keyB.x - sw, keyB.x, h.y) * (1.0 - smoothstep(keyB.y, keyB.y + sw, h.y));
    m *= smoothstep(keyB.z - sw, keyB.z, l) * (1.0 - smoothstep(keyB.w, keyB.w + sw, l));
  }
  if (useShape) {
    vec2 sp = flip ? vec2(uv.x, 1.0 - uv.y) : uv;
    float asp = size.x / size.y;
    vec2 d = (sp - shapeA.xy) * vec2(asp, 1.0);
    float c = cos(shapeB.z), s = sin(shapeB.z);
    d = vec2(d.x * c + d.y * s, -d.x * s + d.y * c) / max(vec2(shapeA.z * asp, shapeA.w), vec2(1e-4));
    float q = shapeRect ? max(abs(d.x), abs(d.y)) : length(d);
    m *= 1.0 - smoothstep(1.0 - max(0.005, shapeB.y), 1.0, q);
  }
  return invert ? 1.0 - m : m;
}
float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
/** smooth noise about -1..1, grains s px across, new for every frame */
float noise(vec2 x, float s, float k) {
  vec2 q = x / s; vec2 i = floor(q); vec2 f = q - i; f = f * f * (3.0 - 2.0 * f);
  float a = hash(vec3(i, seed + k)), b = hash(vec3(i + vec2(1.0, 0.0), seed + k));
  float c = hash(vec3(i + vec2(0.0, 1.0), seed + k)), d = hash(vec3(i + 1.0, seed + k));
  return (mix(mix(a, b, f.x), mix(c, d, f.x), f.y) - 0.5) * 2.0;
}
void main() {
  vec2 u = (uv - 0.5) * crop + 0.5;
  if (face) u = reshape(u);
  vec4 c;
  if (blur > 0.0) {
    c = vec4(0.0); float n = 0.0;
    for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) {
      float w = exp(-float(x * x + y * y) / 6.0);
      c += w * textureLod(tex, clamp(u + vec2(x, y) * vec2(0.034, 0.034), 0.01, 0.99), blur); n += w;
    }
    c /= n; c.rgb *= 0.55;
  } else c = texture(tex, u);
  if (face && skinOn) c.rgb = skinned(c.rgb, u);
  if (grade && !raw && c.a > 0.0 && gl_FragCoord.x >= split) {
    vec3 src = c.rgb / c.a;
    vec3 r = src;
    if (sharpen != 0.0) {
      // what sets a dot apart from the four around it, made stronger
      vec3 near = (texture(tex, u + vec2(texel.x, 0.0)).rgb + texture(tex, u - vec2(texel.x, 0.0)).rgb + texture(tex, u + vec2(0.0, texel.y)).rgb + texture(tex, u - vec2(0.0, texel.y)).rgb) * 0.25;
      r += (src - near) * sharpen * (sharpen > 0.0 ? 2.5 : 1.0);
    }
    if (clarity != 0.0) {
      // the same with a wide neighbourhood, mostly in the middle tones
      float d = dot(src - textureLod(tex, u, clarLod).rgb, L);
      float l0 = clamp(dot(src, L), 0.0, 1.0);
      r += d * clarity * 1.6 * (0.3 + 2.8 * l0 * (1.0 - l0));
    }
    if (hasMatch) r = r * mGain + mAdd;
    r = warm(r, exposure, temperature, tint);
    if (lightsense != 0.0) r = pow(max(r, 0.0), vec3(exp2(-lightsense * 0.7)));
    float l = dot(r, L);
    r += r * (1.0 - smoothstep(0.0, 0.55, l)) * shadows * 0.7 + (1.0 - smoothstep(0.0, 0.35, l)) * max(shadows, 0.0) * 0.05;
    r += (highlights > 0.0 ? (1.0 - r) : r) * smoothstep(0.45, 1.0, l) * highlights * 0.45;
    r += (whites > 0.0 ? r * 0.35 : r * 0.3) * smoothstep(0.35, 1.0, l) * whites;
    r += (blacks > 0.0 ? 0.06 + r * 0.25 : r * 0.7) * (1.0 - smoothstep(0.0, 0.4, l)) * blacks;
    r = (r - 0.46) * (1.0 + contrast * (contrast > 0.0 ? 0.8 : 0.6)) + 0.46;
    r = mix(vec3(dot(r, L)), r, 1.0 + saturation);
    if (vibrance != 0.0) {
      // the dull colours more than the bright ones, so skin stays skin
      float s = max(max(r.r, r.g), r.b) - min(min(r.r, r.g), r.b);
      r = mix(vec3(dot(r, L)), r, 1.0 + vibrance * (vibrance > 0.0 ? 1.0 - smoothstep(0.0, 0.6, s) : 1.0));
    }
    if (hasWheels) {
      r += offsetV;
      r += lift * (1.0 - r);
      r *= gainV;
      r = pow(max(r, 0.0), gammaE);
    }
    if (hasLog) {
      float l2 = clamp(dot(r, L), 0.0, 1.0);
      float lo = 1.0 - smoothstep(0.0, 0.45, l2), hi = smoothstep(0.55, 1.0, l2);
      r += logO + logS * lo + logM * max(0.0, 1.0 - lo - hi) + logH * hi;
    }
    if (hasCurves) {
      vec3 x = clamp(r, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0;
      r = vec3(texture(curves, vec2(x.r, 1.0 / 6.0)).r, texture(curves, vec2(x.g, 1.0 / 6.0)).g, texture(curves, vec2(x.b, 1.0 / 6.0)).b);
      vec3 h = toHsv(r);
      vec3 k = texture(curves, vec2(h.x + 0.5 / 256.0, 0.5)).rgb;
      float w = smoothstep(0.02, 0.2, h.y);
      h.x = fract(h.x + (k.x - 0.5) * 0.5 * w);
      h.y = clamp(h.y * mix(1.0, k.y * 2.0, w), 0.0, 1.0);
      h.z = max(h.z * mix(1.0, 1.0 + (k.z - 0.5) * 1.2, w), 0.0);
      // saturation by lightness, saturation by saturation, lightness by saturation
      float at = clamp(dot(toRgb(h), L), 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0;
      float as_ = h.y * (255.0 / 256.0) + 0.5 / 256.0;
      float ls = texture(curves, vec2(at, 5.0 / 6.0)).r;
      vec2 ss = texture(curves, vec2(as_, 5.0 / 6.0)).gb;
      h.y = clamp(h.y * ls * 2.0 * ss.x * 2.0, 0.0, 1.0);
      h.z = max(h.z * (1.0 + (ss.y - 0.5) * 1.2 * smoothstep(0.02, 0.2, h.y)), 0.0);
      r = toRgb(h);
    }
    float m = 0.0;
    if (localOn > 0) {
      m = picked(src);
      vec3 a = warm(r, localA.x, localB.x, localB.y);
      a = (a - 0.46) * (1.0 + localA.y * (localA.y > 0.0 ? 0.8 : 0.6)) + 0.46;
      if (localB.z != 0.0) { vec3 h = toHsv(clamp(a, 0.0, 1.0)); h.x = fract(h.x + localB.z * 0.5); a = toRgb(h); }
      a = mix(vec3(dot(a, L)), a, 1.0 + localA.z);
      r = mix(r, a, m);
    }
    if (lutMix > 0.0) {
      vec3 x = clamp(r, 0.0, 1.0) * ((lutN - 1.0) / lutN) + 0.5 / lutN;
      r = mix(r, texture(lut, x).rgb, lutMix);
    }
    if (showMask && localOn > 0) r = mix(vec3(dot(r, L)) * 0.3 + 0.08, r, m);
    if (halation > 0.0) {
      // light that went through the film and came back off its back: a red-orange rim on the dark side of what is very bright
      vec3 near = textureLod(tex, u, haloLod).rgb, far = textureLod(tex, u, haloLod + 1.5).rgb;
      float glow = smoothstep(0.3, 0.8, dot(near * 0.5 + far * 0.5, L));
      float self = smoothstep(0.3, 0.8, dot(src, L));
      float rim = max(glow - self, 0.0);
      r += vec3(1.0, 0.32, 0.12) * rim * halation * 1.4 * (1.0 - clamp(r, 0.0, 1.0) * 0.5);
    }
    vec2 d = (uv - 0.5) * 2.0;
    float vg = smoothstep(0.35, 1.5, length(d));
    if (vignette > 0.0) r *= 1.0 - vignette * vg * 0.95;
    else r = mix(r, vec3(1.0), -vignette * vg * 0.85);
    if (fade > 0.0) r = mix(r, r * 0.8 + 0.13, fade);
    if (grain > 0.0) {
      // most in the middle tones, as on film; a little of it in colour
      float l = clamp(dot(r, L), 0.0, 1.0);
      float s = 1.0 + grainSize * 2.5;
      float n = noise(gl_FragCoord.xy, s, 0.0) * 0.7 + noise(gl_FragCoord.xy, s * 0.5, 7.0) * 0.3;
      vec3 tint_ = vec3(noise(gl_FragCoord.xy, s, 13.0), noise(gl_FragCoord.xy, s, 29.0), noise(gl_FragCoord.xy, s, 41.0)) * 0.25;
      r += (n + tint_) * grain * 0.11 * (0.25 + 3.0 * l * (1.0 - l));
    }
    c.rgb = clamp(r, 0.0, 1.0) * c.a;
  }
  o = c * alpha;
}`

/** a whole-picture pass: the finished picture onto the screen, or 10-bit planes into a texture */
const FULL_VS = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`
// to 8 bits at the very end, with a little noise so a smooth sky stays smooth
const SHOW_FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o; uniform sampler2D tex;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 c = texture(tex, uv).rgb;
  float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 71.3) - 1.0;
  o = vec4(clamp(c, 0.0, 1.0) + n / 255.0, 1.0);
}`
// 10-bit 4:2:0 (as ffmpeg gives it, BT.709, video levels) into colours
const YUV_FS = `#version 300 es
precision highp float; precision highp usampler2D;
uniform usampler2D Y, U, V; out vec4 o;
float at(usampler2D t, vec2 q) {
  ivec2 m = textureSize(t, 0) - 1;
  vec2 f = q - 0.5; ivec2 i = ivec2(floor(f)); vec2 w = f - vec2(i);
  float a = float(texelFetch(t, clamp(i, ivec2(0), m), 0).r), b = float(texelFetch(t, clamp(i + ivec2(1, 0), ivec2(0), m), 0).r);
  float c = float(texelFetch(t, clamp(i + ivec2(0, 1), ivec2(0), m), 0).r), d = float(texelFetch(t, clamp(i + ivec2(1, 1), ivec2(0), m), 0).r);
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
void main() {
  float y = (float(texelFetch(Y, ivec2(gl_FragCoord.xy), 0).r) - 64.0) / 876.0;
  vec2 q = gl_FragCoord.xy * 0.5;
  float cb = (at(U, q) - 512.0) / 896.0, cr = (at(V, q) - 512.0) / 896.0;
  o = vec4(y + 1.5748 * cr, y - 0.18732 * cb - 0.46812 * cr, y + 1.8556 * cb, 1.0);
}`

export interface Layer {
  src: TexImageSource | Planes
  /** changes when the picture does; the same key is not uploaded twice */
  key: string
  w: number
  h: number
  /** middle, from the centre of the picture */
  x: number
  y: number
  /** drawn size, px */
  dw: number
  dh: number
  /** degrees */
  rot?: number
  opacity?: number
  color?: Color
  face?: Face | null
  beauty?: Beauty
  /** show only the middle of the source (0..1 of width, height) */
  crop?: [number, number]
  blur?: boolean
  /** an adjustment layer: grades what is already drawn under it */
  adjust?: boolean
}

/** how the preview is looked at; the exported film never uses this */
export interface View {
  /** px from the left: left of it is shown as it was before the grade */
  split?: number
  /** this clip shows what its local correction picks; the rest goes grey */
  mask?: string
  /** nothing graded at all (for the colour picker) */
  raw?: boolean
}

const COLORS = BASIC
const U = ['texel', 'clarLod', 'hasLog', 'logS', 'logM', 'logH', 'logO', 'haloLod', 'seed', 'hasMatch', 'hasWheels', 'hasCurves', 'mGain', 'mAdd', 'lift', 'gammaE', 'gainV', 'offsetV', 'curves', 'lut', 'lutMix', 'lutN', 'localOn', 'useKey', 'useShape', 'invert', 'shapeRect', 'keyA', 'keyB', 'shapeA', 'shapeB', 'localA', 'localB', 'raw', 'showMask', 'flip', 'split']

export class Compositor {
  private gl: WebGL2RenderingContext
  private loc: Record<string, WebGLUniformLocation | null> = {}
  private tex = new Map<string, { t: WebGLTexture; key: string; used: number }>()
  private n = 0
  /** the project folder, for .cube files */
  folder = ''
  private screen: { t: WebGLTexture; w: number; h: number } | null = null
  private none3: WebGLTexture
  private none2: WebGLTexture
  private last: { W: number; H: number; layers: { slot: string; layer: Layer }[]; frame: number } | null = null
  private prog: WebGLProgram
  private show: WebGLProgram
  private yuv: WebGLProgram
  /** float colours can be drawn into: the picture is put together in 16 bits, not 8 */
  private half: boolean
  /** where the layers are put together before the screen */
  private work: { f: WebGLFramebuffer; t: WebGLTexture; w: number; h: number } | null = null
  private planeFb: WebGLFramebuffer
  private planeTex: WebGLTexture[]

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: true }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('这台电脑不支持 WebGL2')
    this.gl = gl
    this.half = !!gl.getExtension('EXT_color_buffer_float')
    const program = (vs: string, fs: string) => {
      const prog = gl.createProgram()!
      for (const [type, code] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
        const s = gl.createShader(type)!
        gl.shaderSource(s, code)
        gl.compileShader(s)
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
        gl.attachShader(prog, s)
      }
      gl.bindAttribLocation(prog, 0, 'p')
      gl.linkProgram(prog)
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog) ?? 'shader')
      return prog
    }
    this.show = program(FULL_VS, SHOW_FS)
    gl.useProgram(this.show)
    gl.uniform1i(gl.getUniformLocation(this.show, 'tex'), 0)
    this.yuv = program(FULL_VS, YUV_FS)
    gl.useProgram(this.yuv)
    for (const [i, n] of ['Y', 'U', 'V'].entries()) gl.uniform1i(gl.getUniformLocation(this.yuv, n), 4 + i)
    this.planeFb = gl.createFramebuffer()!
    this.planeTex = [0, 1, 2].map(() => gl.createTexture()!)
    const prog = (this.prog = program(VS, FS))
    gl.useProgram(prog)
    const b = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    for (const u of [...FILM, 'pic', 'at', 'size', 'rot', 'tex', 'alpha', 'blur', 'crop', 'grade', 'face', 'mask', 'aspect', 'slim', 'chin', 'eyes', 'nose', 'mouth', 'smoothing', 'white', 'mid', 'right', 'up', 'noseAt', 'mouthAt', 'half_', 'skin', 'eyesAt', 'box', 'eye', 'mouthW', 'browsAt', 'topAt', 'skinOn', 'fA', 'fB', 'fC', 'fE', 'fN', 'fM', 'sA', 'sB', 'mk', 'toneC', 'lipC', 'blushC', 'contourC', ...COLORS, ...U]) this.loc[u] = gl.getUniformLocation(prog, u)
    gl.uniform1i(this.loc.tex, 0)
    gl.uniform1i(this.loc.mask, 1)
    gl.uniform1i(this.loc.lut, 2)
    gl.uniform1i(this.loc.curves, 3)
    // something is always bound, or the card complains about an empty unit
    this.none3 = this.table3(new Float32Array([0, 0, 0, 1]), 1)
    this.none2 = this.table2(new Float32Array(SIZE * ROWS * 4))
    gl.activeTexture(gl.TEXTURE0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }

  private table3(data: Float32Array, n: number, t = this.gl.createTexture()!) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_3D, t)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, data)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v)
    gl.activeTexture(gl.TEXTURE0)
    return t
  }
  private table2(data: Float32Array, t = this.gl.createTexture()!) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SIZE, ROWS, 0, gl.RGBA, gl.FLOAT, data)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.activeTexture(gl.TEXTURE0)
    return t
  }
  /** a texture made from numbers, kept while it is used */
  private cached(key: string, make: () => WebGLTexture): WebGLTexture {
    let e = this.tex.get(key)
    if (!e) {
      e = { t: make(), key, used: 0 }
      this.tex.set(key, e)
    }
    e.used = this.n
    return e.t
  }

  /** an empty picture to draw into: 16-bit when the card can */
  private blank(w: number, h: number, t = this.gl.createTexture()!) {
    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, t)
    if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    return t
  }

  /** 10-bit planes into texture `t` (left bound on unit 0), keeping their bits */
  private planes(t: WebGLTexture, f: Planes, W: number, H: number) {
    const { gl } = this
    const { w, h, data } = f
    const cw = w >> 1
    const ch = h >> 1
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)
    const parts: [number, number, number][] = [
      [0, w, h],
      [w * h, cw, ch],
      [w * h + cw * ch, cw, ch],
    ]
    for (const [i, [at, pw, ph]] of parts.entries()) {
      gl.activeTexture(gl.TEXTURE4 + i)
      gl.bindTexture(gl.TEXTURE_2D, this.planeTex[i])
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, pw, ph, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, data.subarray(at, at + pw * ph))
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.activeTexture(gl.TEXTURE0)
    this.blank(w, h, t)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.planeFb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    gl.viewport(0, 0, w, h)
    gl.useProgram(this.yuv)
    gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.enable(gl.BLEND)
    gl.useProgram(this.prog)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.work!.f)
    gl.viewport(0, 0, W, H)
    gl.bindTexture(gl.TEXTURE_2D, t)
  }

  /** the colour of the picture at (x, y), px from the top left, as last drawn */
  pixel(x: number, y: number): [number, number, number] {
    const { gl } = this
    const H = this.canvas.height
    const px = new Uint8Array(4 * 9)
    gl.readPixels(Math.max(0, Math.min(this.canvas.width - 3, Math.round(x) - 1)), Math.max(0, Math.min(H - 3, H - 1 - Math.round(y) - 1)), 3, 3, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const out: [number, number, number] = [0, 0, 0]
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) out[k] += px[i * 4 + k] / 255 / 9
    return out
  }

  /** the last picture once more, looked at another way (nothing is uploaded again) */
  again(view?: View) {
    if (this.last) this.draw(this.last.W, this.last.H, this.last.layers, view, this.last.frame)
  }

  /** `slot` names a texture that is used again for the next picture of the same layer */
  /** `frame` (of the timeline) picks the film grain, so the same frame always has the same */
  draw(W: number, H: number, layers: { slot: string; layer: Layer }[], view: View = {}, frame = 0) {
    const { gl, loc } = this
    this.last = { W, H, layers, frame }
    gl.uniform1i(loc.raw, view.raw ? 1 : 0)
    gl.uniform1f(loc.split, view.split ?? 0)
    gl.uniform1f(loc.seed, frame % 4096)
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W
      this.canvas.height = H
    }
    this.n++
    if (!this.work || this.work.w !== W || this.work.h !== H) {
      if (this.work) {
        gl.deleteFramebuffer(this.work.f)
        gl.deleteTexture(this.work.t)
      }
      const t = this.blank(W, H)
      const f = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
      this.work = { f, t, w: W, h: H }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.work.f)
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(loc.pic, W, H)
    for (const { slot, layer: l } of layers) {
      gl.uniform1i(loc.flip, l.adjust ? 1 : 0)
      if (l.adjust) {
        if (!this.screen || this.screen.w !== W || this.screen.h !== H) {
          if (this.screen) gl.deleteTexture(this.screen.t)
          this.screen = { t: this.blank(W, H), w: W, h: H }
        }
        gl.bindTexture(gl.TEXTURE_2D, this.screen.t)
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H)
        // halation looks at a blurred copy
        const glow = (l.color?.halation ?? 0) > 0
        if (glow) gl.generateMipmap(gl.TEXTURE_2D)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, glow ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
        gl.uniform2f(loc.at, 0, 0)
        gl.uniform2f(loc.size, W, H)
        gl.uniform1f(loc.rot, 0)
        gl.uniform1f(loc.alpha, l.opacity ?? 1)
        gl.uniform1f(loc.blur, 0)
        gl.uniform2f(loc.crop, 1, 1)
        gl.uniform1i(loc.face, 0)
        this.grade(slot, l, view, W, H)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        continue
      }
      let e = this.tex.get(slot)
      if (!e) {
        e = { t: gl.createTexture()!, key: '', used: 0 }
        this.tex.set(slot, e)
      }
      gl.bindTexture(gl.TEXTURE_2D, e.t)
      if (e.key !== l.key) {
        if (isPlanes(l.src)) this.planes(e.t, l.src, W, H)
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, l.src)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        e.key = l.key
      }
      e.used = this.n
      gl.uniform2f(loc.at, l.x, l.y)
      gl.uniform2f(loc.size, l.dw, l.dh)
      gl.uniform1f(loc.rot, ((l.rot ?? 0) * Math.PI) / 180)
      gl.uniform1f(loc.alpha, l.opacity ?? 1)
      gl.uniform1f(loc.blur, l.blur ? Math.max(0.01, Math.log2(Math.max(l.w, l.h)) - 5) : 0)
      gl.uniform2f(loc.crop, ...(l.crop ?? [1, 1]))
      this.grade(slot, l, view, l.w, l.h)
      this.face(slot, l)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    // onto the screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.useProgram(this.show)
    gl.disable(gl.BLEND)
    gl.bindTexture(gl.TEXTURE_2D, this.work.t)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.enable(gl.BLEND)
    gl.useProgram(this.prog)
    for (const [k, e] of this.tex)
      if (this.n - e.used > 90) {
        gl.deleteTexture(e.t)
        this.tex.delete(k)
      }
  }

  /** w, h: the size of the picture texture */
  private grade(slot: string, l: Layer, view: View, w: number, h: number) {
    const { gl, loc } = this
    const c = active(l.color)
    const on = !l.blur && graded(c)
    gl.uniform1i(loc.grade, on ? 1 : 0)
    if (!on || !c) return
    for (const k of COLORS) gl.uniform1f(loc[k], (c[k] ?? 0) / 100)
    for (const k of FILM) gl.uniform1f(loc[k], (c[k] ?? (k === 'grainSize' ? 35 : 0)) / 100)
    // the halo reaches 0.4% to 4% of the picture's height
    gl.uniform1f(loc.haloLod, Math.max(0, Math.log2(Math.max(w, h) * (0.004 + ((c.halationSize ?? 40) / 100) * 0.036))))
    gl.uniform2f(loc.texel, 1 / w, 1 / h)
    // the neighbourhood that clarity compares with: 2% of the picture
    gl.uniform1f(loc.clarLod, Math.max(0, Math.log2(Math.max(w, h) * 0.02)))
    const lg = hasLog(c)
    gl.uniform1i(loc.hasLog, lg ? 1 : 0)
    if (lg) {
      const v = logWheels(c)
      gl.uniform3f(loc.logS, ...v.shadow)
      gl.uniform3f(loc.logM, ...v.mid)
      gl.uniform3f(loc.logH, ...v.high)
      gl.uniform3f(loc.logO, ...v.offset)
    }
    gl.uniform1i(loc.hasMatch, c.match ? 1 : 0)
    if (c.match) {
      gl.uniform3f(loc.mGain, ...c.match.gain)
      gl.uniform3f(loc.mAdd, ...c.match.add)
    }
    const wh = hasWheels(c)
    gl.uniform1i(loc.hasWheels, wh ? 1 : 0)
    if (wh) {
      const v = wheels(c)
      gl.uniform3f(loc.lift, ...v.lift)
      gl.uniform3f(loc.gammaE, ...v.gamma)
      gl.uniform3f(loc.gainV, ...v.gain)
      gl.uniform3f(loc.offsetV, ...v.offset)
    }
    const cu = hasCurves(c)
    gl.uniform1i(loc.hasCurves, cu ? 1 : 0)
    // made first: making one switches the active unit back to 0
    const curves = cu ? this.cached(`curves:${curveKey(c)}`, () => this.table2(curveTable(c))) : this.none2
    const lt = lutOf(c, this.folder)
    const lut = lt ? this.cached(`lut:${lt.key}`, () => this.table3(lt.lut.data, lt.lut.n)) : this.none3
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, curves)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_3D, lut)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1f(loc.lutMix, lt ? (c.lut?.mix ?? 100) / 100 : 0)
    gl.uniform1f(loc.lutN, lt?.lut.n ?? 1)
    const lc = c.local
    const local = !!lc && (!!lc.key || !!lc.shape) && (LOCAL.some((k) => lc[k]) || view.mask === slot)
    gl.uniform1i(loc.localOn, local ? 1 : 0)
    gl.uniform1i(loc.showMask, local && view.mask === slot ? 1 : 0)
    if (local && lc) {
      gl.uniform1i(loc.useKey, lc.key ? 1 : 0)
      gl.uniform1i(loc.useShape, lc.shape ? 1 : 0)
      gl.uniform1i(loc.invert, lc.invert ? 1 : 0)
      const k = lc.key
      if (k) {
        gl.uniform4f(loc.keyA, k.hue / 360, k.width / 360, (k.soft ?? 40) / 100, 0)
        gl.uniform4f(loc.keyB, (k.sat?.[0] ?? 0) / 100, (k.sat?.[1] ?? 100) / 100, (k.lum?.[0] ?? 0) / 100, (k.lum?.[1] ?? 100) / 100)
      }
      const sh = lc.shape
      if (sh) {
        gl.uniform1i(loc.shapeRect, sh.kind === 'rect' ? 1 : 0)
        gl.uniform4f(loc.shapeA, sh.x, sh.y, sh.w, sh.h)
        gl.uniform4f(loc.shapeB, 0, (sh.soft ?? 30) / 100, ((sh.rot ?? 0) * Math.PI) / 180, 0)
      }
      const v = (x: number | undefined) => (x ?? 0) / 100
      gl.uniform3f(loc.localA, v(lc.exposure), v(lc.contrast), v(lc.saturation))
      gl.uniform3f(loc.localB, v(lc.temperature), v(lc.tint), v(lc.hue))
    }
  }

  private face(slot: string, l: Layer) {
    const { gl, loc } = this
    const b = beautyOn(l.beauty)
    const f = l.blur || !pretty(b) ? null : l.face
    gl.uniform1i(loc.face, f ? 1 : 0)
    if (!f || !b) return
    gl.activeTexture(gl.TEXTURE1)
    let e = this.tex.get(`${slot}/mask`)
    if (!e) {
      e = { t: gl.createTexture()!, key: '', used: 0 }
      this.tex.set(`${slot}/mask`, e)
    }
    gl.bindTexture(gl.TEXTURE_2D, e.t)
    if (e.key !== f.key) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.mask)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      e.key = f.key
    }
    e.used = this.n
    gl.activeTexture(gl.TEXTURE0)
    const v = faceNumbers(b, f.fade)
    gl.uniform1f(loc.aspect, l.w / l.h)
    for (const k of ['slim', 'chin', 'eyes', 'nose', 'mouth', 'smoothing', 'white'] as const) gl.uniform1f(loc[k], v[k])
    for (const k of ['fA', 'fB', 'fC', 'fE', 'fN', 'fM', 'sA', 'sB', 'mk'] as const) gl.uniform4f(loc[k], ...v[k])
    for (const k of ['toneC', 'lipC', 'blushC', 'contourC'] as const) gl.uniform3f(loc[k], ...v[k])
    gl.uniform1i(loc.skinOn, v.skinOn ? 1 : 0)
    gl.uniform2f(loc.mid, ...f.mid)
    gl.uniform2f(loc.right, ...f.right)
    gl.uniform2f(loc.up, ...f.up)
    gl.uniform2f(loc.noseAt, ...f.nose)
    gl.uniform2f(loc.mouthAt, ...f.mouth)
    gl.uniform2f(loc.topAt, ...f.top)
    gl.uniform3f(loc.half_, ...f.size)
    gl.uniform3f(loc.skin, ...f.skin)
    gl.uniform4f(loc.eyesAt, ...f.eyes)
    gl.uniform4f(loc.browsAt, ...f.brows)
    gl.uniform4f(loc.box, ...f.box)
    gl.uniform1f(loc.eye, f.eye)
    gl.uniform1f(loc.mouthW, f.mouthW)
  }

  dispose() {
    for (const e of this.tex.values()) this.gl.deleteTexture(e.t)
    if (this.screen) this.gl.deleteTexture(this.screen.t)
    if (this.work) {
      this.gl.deleteFramebuffer(this.work.f)
      this.gl.deleteTexture(this.work.t)
    }
    for (const t of this.planeTex) this.gl.deleteTexture(t)
    this.gl.deleteFramebuffer(this.planeFb)
    this.gl.deleteTexture(this.none2)
    this.gl.deleteTexture(this.none3)
    this.tex.clear()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
