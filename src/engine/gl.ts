// Puts the layers of one frame together on the graphics card: place, size, turn,
// opacity, colour, blurred background.

import type { Beauty, Color } from '../shared/model'
import { pretty, type Face } from './face'

const VS = `#version 300 es
in vec2 p; out vec2 uv;
uniform vec2 pic, at, size; uniform float rot;
void main() {
  uv = p * 0.5 + 0.5; uv.y = 1.0 - uv.y;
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
uniform bool grade;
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
  if (grade && c.a > 0.0) {
    vec3 r = c.rgb / c.a;
    r = pow(max(r, 0.0), vec3(2.2)) * exp2(exposure * 1.5);
    r *= vec3(1.0 + temperature * 0.28, 1.0 + temperature * 0.02 - tint * 0.16, 1.0 - temperature * 0.28);
    r = pow(r, vec3(1.0 / 2.2));
    float l = dot(r, L);
    r += r * (1.0 - smoothstep(0.0, 0.55, l)) * shadows * 0.7 + (1.0 - smoothstep(0.0, 0.35, l)) * max(shadows, 0.0) * 0.05;
    r += (highlights > 0.0 ? (1.0 - r) : r) * smoothstep(0.45, 1.0, l) * highlights * 0.45;
    r = (r - 0.46) * (1.0 + contrast * (contrast > 0.0 ? 0.8 : 0.6)) + 0.46;
    r = mix(vec3(dot(r, L)), r, 1.0 + saturation);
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
}

const COLORS = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'vignette'] as const

export class Compositor {
  private gl: WebGL2RenderingContext
  private loc: Record<string, WebGLUniformLocation | null> = {}
  private tex = new Map<string, { t: WebGLTexture; key: string; used: number }>()
  private n = 0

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
    for (const u of ['pic', 'at', 'size', 'rot', 'tex', 'alpha', 'blur', 'crop', 'grade', 'face', 'mask', 'aspect', 'slim', 'chin', 'eyes', 'nose', 'mouth', 'smoothing', 'white', 'mid', 'right', 'up', 'noseAt', 'mouthAt', 'half_', 'skin', 'eyesAt', 'box', 'eye', 'mouthW', ...COLORS]) this.loc[u] = gl.getUniformLocation(prog, u)
    gl.uniform1i(this.loc.tex, 0)
    gl.uniform1i(this.loc.mask, 1)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }

  /** `slot` names a texture that is used again for the next picture of the same layer */
  draw(W: number, H: number, layers: { slot: string; layer: Layer }[]) {
    const { gl, loc } = this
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
      const on = !!l.color && COLORS.some((c) => l.color![c])
      gl.uniform1i(loc.grade, on ? 1 : 0)
      if (on) for (const c of COLORS) gl.uniform1f(loc[c], (l.color![c] ?? 0) / 100)
      this.face(slot, l)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    for (const [k, e] of this.tex)
      if (this.n - e.used > 90) {
        gl.deleteTexture(e.t)
        this.tex.delete(k)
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
    this.tex.clear()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
