// Puts the layers of one frame together on the graphics card: place, size, turn,
// opacity, colour, blurred background.

import type { Beauty, Color } from '../shared/model'
import { pretty, type Face } from './face'
import { BASIC, curveKey, curveTable, graded, hasCurves, hasWheels, LOCAL, lutOf, SIZE, wheels } from './grade'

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
uniform bool grade, raw, showMask, flip;
uniform float split; uniform vec2 size;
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
const vec3 L = vec3(0.2126, 0.7152, 0.0722);
// larger (or smaller) around a point, untouched from r on
vec2 grow(vec2 x, vec2 c, vec2 r, float k) {
  vec2 d = (x - c); float q = dot(vec2(dot(d, right) / r.x, dot(d, up) / r.y), vec2(dot(d, right) / r.x, dot(d, up) / r.y));
  if (q >= 1.0) return x;
  float w = (1.0 - q) * (1.0 - q);
  return x - d * k * w;
}
/** where in the source the dot that ends up at u comes from */
vec2 reshape(vec2 u) {
  vec2 A = vec2(aspect, 1.0);
  vec2 x = u * A;
  x = grow(x, eyesAt.xy * A, vec2(eye * 2.1, eye * 1.9), eyes * 0.40);
  x = grow(x, eyesAt.zw * A, vec2(eye * 2.1, eye * 1.9), eyes * 0.40);
  x = grow(x, mouthAt * A, vec2(mouthW * 1.9, mouthW * 1.4), mouth * 0.34);
  // sideways only
  vec2 n = x - noseAt * A; float s = dot(n, right); float t = dot(n, up);
  float q = pow(s / (eye * 1.9), 2.0) + pow((t - eye * 0.5) / (eye * 2.6), 2.0);
  if (q < 1.0) x += right * s * nose * 0.45 * (1.0 - q) * (1.0 - q);
  // the lower half of the face: full from the mouth to the jaw, nothing at the eyes or under the chin
  vec2 d = x - mid * A; s = dot(d, right); t = dot(d, up) / half_.z;
  float a = abs(s) / (s < 0.0 ? half_.x : half_.y);
  float side = 1.0 - smoothstep(0.85, 2.0, a);
  float part = smoothstep(0.55, -0.35, t) * (1.0 - smoothstep(0.95, 1.75, -t));
  x += right * s * slim * 0.30 * side * part;
  float low = smoothstep(0.35, 1.0, -t) * (1.0 - smoothstep(1.0, 2.0, -t)) * (1.0 - smoothstep(0.35, 1.3, a));
  x += up * half_.z * chin * 0.22 * low;
  return x / A;
}
vec3 skinned(vec3 c, vec2 u) {
  vec2 m = (u - box.xy) / box.zw;
  if (m.x <= 0.0 || m.y <= 0.0 || m.x >= 1.0 || m.y >= 1.0) return c;
  // only what has the colour of the cheeks: not the hair, a hat or glasses
  float ls = dot(skin, L); float lc = dot(c, L);
  vec3 tone = c / max(lc, 0.04) - skin / max(ls, 0.04);
  vec2 where = texture(mask, m).rg; float lit = smoothstep(0.25, 0.6, lc / max(ls, 0.04));
  float k = where.r * exp(-dot(tone, tone) * 2.2) * lit;
  // outside the face a wall may be nearly as warm: be strict
  float wide = max(k, where.g * exp(-dot(tone, tone) * 45.0) * lit);
  if (wide < 0.004) return c;
  vec3 sum = c; float n = 1.0;
  vec2 R = vec2((half_.x + half_.y) / aspect, half_.x + half_.y) * 0.045;
  for (int i = 0; i < 28; i++) {
    float f = (float(i) + 0.5) / 28.0; float a = float(i) * 2.39996;
    vec3 s = texture(tex, u + vec2(cos(a), sin(a)) * sqrt(f) * R).rgb;
    vec3 e = s - c; float w = exp(-dot(e, e) * mix(130.0, 50.0, smoothing)) * (1.0 - 0.6 * f);
    sum += s * w; n += w;
  }
  vec3 flat_ = sum / n;
  // a little of the fine detail stays, or it looks like plastic
  vec3 r = mix(c, flat_ + (c - flat_) * 0.18, k * smoothing);
  float lift = wide * white;
  r = mix(r, 1.0 - (1.0 - r) * (1.0 - r * 0.55), lift * 0.75);
  r = mix(r, vec3(dot(r, L)), lift * 0.12);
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
  if (face && (smoothing > 0.0 || white > 0.0)) c.rgb = skinned(c.rgb, u);
  if (grade && !raw && c.a > 0.0 && gl_FragCoord.x >= split) {
    vec3 src = c.rgb / c.a;
    vec3 r = src;
    if (hasMatch) r = r * mGain + mAdd;
    r = warm(r, exposure, temperature, tint);
    float l = dot(r, L);
    r += r * (1.0 - smoothstep(0.0, 0.55, l)) * shadows * 0.7 + (1.0 - smoothstep(0.0, 0.35, l)) * max(shadows, 0.0) * 0.05;
    r += (highlights > 0.0 ? (1.0 - r) : r) * smoothstep(0.45, 1.0, l) * highlights * 0.45;
    r = (r - 0.46) * (1.0 + contrast * (contrast > 0.0 ? 0.8 : 0.6)) + 0.46;
    r = mix(vec3(dot(r, L)), r, 1.0 + saturation);
    if (hasWheels) {
      r += offsetV;
      r += lift * (1.0 - r);
      r *= gainV;
      r = pow(max(r, 0.0), gammaE);
    }
    if (hasCurves) {
      vec3 x = clamp(r, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0;
      r = vec3(texture(curves, vec2(x.r, 0.25)).r, texture(curves, vec2(x.g, 0.25)).g, texture(curves, vec2(x.b, 0.25)).b);
      vec3 h = toHsv(r);
      vec3 k = texture(curves, vec2(h.x + 0.5 / 256.0, 0.75)).rgb;
      float w = smoothstep(0.02, 0.2, h.y);
      h.x = fract(h.x + (k.x - 0.5) * 0.5 * w);
      h.y = clamp(h.y * mix(1.0, k.y * 2.0, w), 0.0, 1.0);
      h.z = max(h.z * mix(1.0, 1.0 + (k.z - 0.5) * 1.2, w), 0.0);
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
    vec2 d = (uv - 0.5) * 2.0;
    r *= 1.0 - vignette * smoothstep(0.35, 1.5, length(d)) * 0.95;
    c.rgb = clamp(r, 0.0, 1.0) * c.a;
  }
  o = c * alpha;
}`

export interface Layer {
  src: TexImageSource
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
const U = ['hasMatch', 'hasWheels', 'hasCurves', 'mGain', 'mAdd', 'lift', 'gammaE', 'gainV', 'offsetV', 'curves', 'lut', 'lutMix', 'lutN', 'localOn', 'useKey', 'useShape', 'invert', 'shapeRect', 'keyA', 'keyB', 'shapeA', 'shapeB', 'localA', 'localB', 'raw', 'showMask', 'flip', 'split']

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
  private last: { W: number; H: number; layers: { slot: string; layer: Layer }[] } | null = null

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: true }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('这台电脑不支持 WebGL2')
    this.gl = gl
    const prog = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, code)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      gl.attachShader(prog, s)
    }
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog) ?? 'shader')
    gl.useProgram(prog)
    const b = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const a = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    for (const u of ['pic', 'at', 'size', 'rot', 'tex', 'alpha', 'blur', 'crop', 'grade', 'face', 'mask', 'aspect', 'slim', 'chin', 'eyes', 'nose', 'mouth', 'smoothing', 'white', 'mid', 'right', 'up', 'noseAt', 'mouthAt', 'half_', 'skin', 'eyesAt', 'box', 'eye', 'mouthW', ...COLORS, ...U]) this.loc[u] = gl.getUniformLocation(prog, u)
    gl.uniform1i(this.loc.tex, 0)
    gl.uniform1i(this.loc.mask, 1)
    gl.uniform1i(this.loc.lut, 2)
    gl.uniform1i(this.loc.curves, 3)
    // something is always bound, or the card complains about an empty unit
    this.none3 = this.table3(new Float32Array([0, 0, 0, 1]), 1)
    this.none2 = this.table2(new Float32Array(SIZE * 2 * 4))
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
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SIZE, 2, 0, gl.RGBA, gl.FLOAT, data)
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
    if (this.last) this.draw(this.last.W, this.last.H, this.last.layers, view)
  }

  /** `slot` names a texture that is used again for the next picture of the same layer */
  draw(W: number, H: number, layers: { slot: string; layer: Layer }[], view: View = {}) {
    const { gl, loc } = this
    this.last = { W, H, layers }
    gl.uniform1i(loc.raw, view.raw ? 1 : 0)
    gl.uniform1f(loc.split, view.split ?? 0)
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W
      this.canvas.height = H
    }
    this.n++
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(loc.pic, W, H)
    for (const { slot, layer: l } of layers) {
      gl.uniform1i(loc.flip, l.adjust ? 1 : 0)
      if (l.adjust) {
        if (!this.screen || this.screen.w !== W || this.screen.h !== H) {
          if (this.screen) gl.deleteTexture(this.screen.t)
          const t = gl.createTexture()!
          gl.bindTexture(gl.TEXTURE_2D, t)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
          this.screen = { t, w: W, h: H }
        }
        gl.bindTexture(gl.TEXTURE_2D, this.screen.t)
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H)
        gl.uniform2f(loc.at, 0, 0)
        gl.uniform2f(loc.size, W, H)
        gl.uniform1f(loc.rot, 0)
        gl.uniform1f(loc.alpha, l.opacity ?? 1)
        gl.uniform1f(loc.blur, 0)
        gl.uniform2f(loc.crop, 1, 1)
        gl.uniform1i(loc.face, 0)
        this.grade(slot, l, view)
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
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, l.src)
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
      this.grade(slot, l, view)
      this.face(slot, l)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    for (const [k, e] of this.tex)
      if (this.n - e.used > 90) {
        gl.deleteTexture(e.t)
        this.tex.delete(k)
      }
  }

  private grade(slot: string, l: Layer, view: View) {
    const { gl, loc } = this
    const c = l.color
    const on = !l.blur && graded(c)
    gl.uniform1i(loc.grade, on ? 1 : 0)
    if (!on || !c) return
    for (const k of COLORS) gl.uniform1f(loc[k], (c[k] ?? 0) / 100)
    gl.uniform1i(loc.hasMatch, c.match ? 1 : 0)
    if (c.match) {
      gl.uniform3f(loc.mGain, ...c.match.gain)
      gl.uniform3f(loc.mAdd, ...c.match.add)
    }
    const w = hasWheels(c)
    gl.uniform1i(loc.hasWheels, w ? 1 : 0)
    if (w) {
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
    const f = l.blur || !pretty(l.beauty) ? null : l.face
    gl.uniform1i(loc.face, f ? 1 : 0)
    if (!f) return
    const b = l.beauty!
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
    const at = (v: number | undefined) => ((v ?? 0) / 100) * f.fade
    gl.uniform1f(loc.aspect, l.w / l.h)
    gl.uniform1f(loc.slim, at(b.slim))
    gl.uniform1f(loc.chin, at(b.chin))
    gl.uniform1f(loc.eyes, at(b.eyes))
    gl.uniform1f(loc.nose, at(b.nose))
    gl.uniform1f(loc.mouth, at(b.mouth))
    gl.uniform1f(loc.smoothing, at(b.smooth))
    gl.uniform1f(loc.white, at(b.white))
    gl.uniform2f(loc.mid, ...f.mid)
    gl.uniform2f(loc.right, ...f.right)
    gl.uniform2f(loc.up, ...f.up)
    gl.uniform2f(loc.noseAt, ...f.nose)
    gl.uniform2f(loc.mouthAt, ...f.mouth)
    gl.uniform3f(loc.half_, ...f.size)
    gl.uniform3f(loc.skin, ...f.skin)
    gl.uniform4f(loc.eyesAt, ...f.eyes)
    gl.uniform4f(loc.box, ...f.box)
    gl.uniform1f(loc.eye, f.eye)
    gl.uniform1f(loc.mouthW, f.mouthW)
  }

  dispose() {
    for (const e of this.tex.values()) this.gl.deleteTexture(e.t)
    if (this.screen) this.gl.deleteTexture(this.screen.t)
    this.gl.deleteTexture(this.none2)
    this.gl.deleteTexture(this.none3)
    this.tex.clear()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
