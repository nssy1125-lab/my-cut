// 把镜头和动画放上时间轴。由 make.mjs 叫，不用自己跑。
import path from 'node:path'

export default (p, m, ctx, J) => {
  const at = (f) => Object.values(p.assets).find((a) => a.path && path.resolve(ctx.dir, a.path) === path.resolve(f))
  const main = p.tracks.find((t) => t.main)
  const mine = (id) => id.startsWith('life-') || id.startsWith('snd-')
  if (J.step === 'shots') {
    const clips = J.shots.map((s) => {
      const a = at(s.file)
      const f = Math.max(p.width / a.width, p.height / a.height) * s.z
      const lim = (v, size, room) => Math.max(-(size - room) / 2, Math.min((size - room) / 2, v))
      const speed = s.speed && s.speed !== 1 ? { speed: s.speed } : {}
      return { id: s.id, type: 'media', asset: a.id, start: m.q(p, s.a), in: s.in, dur: m.q(p, s.b - s.a), muted: true, fit: 'cover', scale: s.z, zoomTo: s.push, x: Math.round(lim((0.5 - s.cx) * a.width * f, a.width * f, p.width)), y: Math.round(lim((0.5 - s.cy) * a.height * f, a.height * f, p.height)), ...speed, color: s.color }
    })
    return { ...p, tracks: p.tracks.filter((t) => t.id !== 'life').map((t) => (t === main ? { ...t, clips } : { ...t, clips: t.clips.filter((c) => !mine(c.id)) })) }
  }
  // 透明的动画，一段一段接着放。卡片是直的，所以转 90 度
  const assets = { ...p.assets, ...Object.fromEntries(J.parts.map((x) => [x.asset.id, x.asset])) }
  const clips = J.parts.map((x, i) => ({ id: `life-over-${i}`, type: 'media', asset: x.asset.id, start: m.q(p, x.a), in: 0, dur: m.q(p, x.b - x.a), rot: -90, fit: 'contain', backdrop: 'none', scale: 1.77778, muted: true }))
  const tracks = p.tracks.filter((t) => t.id !== 'life')
  tracks.splice(tracks.findIndex((t) => t.main) + 1, 0, { id: 'life', name: '动画', kind: 'video', clips })
  const used = new Set(tracks.flatMap((t) => t.clips.map((c) => c.asset)))
  return { ...p, tracks, assets: Object.fromEntries(Object.entries(assets).filter(([id, a]) => used.has(id) || !/(^|[\\/])cards[\\/]/.test(a.path ?? ''))) }
}
