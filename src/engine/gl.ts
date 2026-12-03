// Puts the layers of one frame together on the graphics card: place, size, turn,
// opacity, colour, blurred background.

import type { Color } from '../shared/model'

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
const vec3 L = vec3(0.2126, 0.7152, 0.0722);
void main() {
  vec2 u = (uv - 0.5) * crop + 0.5;
  vec4 c;
  if (blur > 0.0) {
    c = vec4(0.0); float n = 0.0;
    for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) {
      float w = exp(-float(x * x + y * y) / 6.0);
      c += w * textureLod(tex, clamp(u + vec2(x, y) * vec2(0.034, 0.034), 0.01, 0.99), blur); n += w;
    }
    c /= n; c.rgb *= 0.55;
  } else c = texture(tex, u);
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
    gl.useProgram(prog)
    const b = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const a = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    for (const u of ['pic', 'at', 'size', 'rot', 'tex', 'alpha', 'blur', 'crop', 'grade', ...COLORS]) this.loc[u] = gl.getUniformLocation(prog, u)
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
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    for (const [k, e] of this.tex)
      if (this.n - e.used > 90) {
        gl.deleteTexture(e.t)
        this.tex.delete(k)
      }
  }

  dispose() {
    for (const e of this.tex.values()) this.gl.deleteTexture(e.t)
    this.tex.clear()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
