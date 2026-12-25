// 找一首歌的拍子：一拍几秒、最重的那一下在哪里。node beat.mjs 歌.mp3
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { main, pcm } from './tools.mjs'

const [R, HOP, N] = [22050, 128, 1024]
const FR = R / HOP

/** 每一小格的能量变化（鼓点会很高），和低音、全部的能量 */
function flux(x) {
  const n = Math.max(0, Math.floor((x.length - N) / HOP))
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
  const rev = new Uint16Array(N)
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 10; b++) r |= ((i >> b) & 1) << (9 - b); rev[i] = r }
  const cs = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N))
  const sn = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N))
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  const H = N / 2
  const S = new Float32Array(n * H)
  const low = new Float64Array(n)
  const all = new Float64Array(n)
  let top = 0
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < N; i++) { re[rev[i]] = x[k * HOP + i] * win[i]; im[rev[i]] = 0 }
    for (let len = 2; len <= N; len <<= 1) {
      const step = N / len
      for (let i = 0; i < N; i += len) for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2, c = cs[j * step], s = sn[j * step]
        const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
      }
    }
    for (let i = 0; i < H; i++) { const e = re[i] ** 2 + im[i] ** 2; S[k * H + i] = Math.sqrt(e); if (S[k * H + i] > top) top = S[k * H + i]; all[k] += e; if (i * R / N < 200) low[k] += e }
  }
  const d = new Float64Array(n)
  for (let i = 0; i < S.length; i++) S[i] = Math.log1p((20 * S[i]) / (top || 1))
  for (let k = 3; k < n; k++) for (let i = 0; i < H; i++) { const v = S[k * H + i] - S[(k - 3) * H + i]; if (v > 0) d[k] += v }
  return { d, low, all }
}
const smooth = (x, w) => {
  const o = new Float64Array(x.length)
  let s = 0
  const h = Math.floor(w / 2)
  for (let i = -h; i < x.length; i++) { if (i + h < x.length) s += x[i + h]; if (i - h - 1 >= 0) s -= x[i - h - 1]; if (i >= 0) o[i] = Math.max(0, s / w) }
  return o
}
/** 每拍取一个点，挑最响的那一排 */
function score(b, x) {
  const n = Math.floor((x.length - 2) / (b * FR))
  let best = [-1, 0]
  for (let o = 0; o < b * FR; o += 2) { let s = 0; for (let i = 0; i < n; i++) s += x[Math.floor(i * b * FR + o)]; if (s / n > best[0]) best = [s / n, o / FR] }
  return best
}
/** { beat 一拍几秒, drop 最重的一下在歌的第几秒, others 其他可以用的重拍 } */
export function beatOf(file, before = 4) {
  const { d: raw, low, all } = flux(pcm(file, R, 0, 330))
  const avg = smooth(raw, Math.floor(FR * 0.5))
  const d = raw.map((v, i) => Math.max(0, v - avg[i]))
  const e = smooth(d, 5)
  const tries = []
  for (let b = 0.44; b < 0.7; b += 0.0005) tries.push([score(b, e)[0], b])
  tries.sort((a, b) => b[0] - a[0])
  let beat = tries[0][1]
  let most = -1
  for (let b = beat - 0.0008; b < beat + 0.0008; b += 0.00005) { const s = score(b, e)[0]; if (s > most) { most = s; var fine = b } }
  beat = fine
  const B = Math.round(beat * FR)
  const top = Math.max(...d)
  const mean = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i]; return s / Math.max(1, b - a) }
  const hits = []
  for (let k = before * B; k + 8 * B < d.length; k++) {
    let peak = d[k] > top * 0.2
    for (let j = 1; peak && j <= 20; j++) if (d[k - j] > d[k] || d[k + j] > d[k]) peak = false
    if (!peak) continue
    const q = (x) => 10 * Math.log10((mean(x, k, k + 8 * B) + 1e-6) / (mean(x, k - before * B, k - 3) + 1e-6))
    hits.push([q(low) * 0.6 + q(all) * 0.4 + (2 * d[k]) / top, (k * HOP + N / 2) / R])
  }
  hits.sort((a, b) => b[0] - a[0])
  // 重拍要落在拍子上，不能落在两拍中间
  const grid = score(beat, e)[1] + N / 2 / R
  for (const h of hits) { const off = (((h[1] - grid) / beat) % 1 + 1) % 1; if (off > 0.2 && off < 0.8) h[0] -= 6 }
  hits.sort((a, b) => b[0] - a[0])
  const out = []
  for (const [, t] of hits) if (out.every((x) => Math.abs(x - t) > 2) && out.length < 4) out.push(+t.toFixed(3))
  return { beat: +beat.toFixed(4), drop: out[0] ?? 0, others: out.slice(1), also: tries.filter(([, b]) => Math.abs(b - beat) > 0.02).slice(0, 1).map(([, b]) => +b.toFixed(3)) }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(() => { for (const f of process.argv.slice(2)) console.log(path.basename(f), beatOf(f)) })
