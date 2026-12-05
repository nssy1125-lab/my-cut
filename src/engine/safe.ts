// Text under the buttons of Instagram and Facebook.

import { end, isText, safeZones, styleOf, type Project, type TextClip } from '../shared/model'
import { textImage } from './compose'
import { loadFont } from './text'

/** which parts of the app would cover this text */
export function covered(p: Project, c: TextClip): string[] {
  const zones = safeZones(p)
  if (!zones.length || (!c.text.trim() && !c.sub)) return []
  const { img } = textImage(p, c)
  const k = c.scale ?? 1
  const r = ((c.rot ?? 0) * Math.PI) / 180
  const x = p.width / 2 + (c.x ?? 0)
  const y = p.height / 2 + (c.y ?? styleOf(p, c).y ?? 0)
  const hit = new Set<string>()
  for (const [l, t, rr, b] of img.ink) {
    const pts = [[l, t], [rr, t], [l, b], [rr, b]].map(([px, py]) => [x + k * (px * Math.cos(r) - py * Math.sin(r)), y + k * (px * Math.sin(r) + py * Math.cos(r))])
    const [x0, x1] = [Math.min(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[0]))]
    const [y0, y1] = [Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[1]))]
    for (const z of zones) if (x1 > z.l + 2 && x0 < z.r - 2 && y1 > z.t + 2 && y0 < z.b - 2) hit.add(z.name)
  }
  return [...hit]
}

/** every text that is covered for long enough to matter, in plain words */
export async function coveredTexts(p: Project): Promise<string[]> {
  if (!safeZones(p).length) return []
  const all = p.tracks.filter((t) => t.kind === 'text' && !t.hidden).flatMap((t) => t.clips.filter(isText).filter((c) => !c.off))
  await Promise.all(all.flatMap((c) => [loadFont(styleOf(p, c).font), loadFont(styleOf(p, c).subFont)]))
  await document.fonts.ready
  return all
    .filter((c) => c.dur >= 0.4)
    .sort((a, b) => a.start - b.start)
    .flatMap((c) => {
      const z = covered(p, c)
      return z.length ? [`${c.start.toFixed(2)}–${end(c).toFixed(2)} 秒「${c.text.replace(/\n/g, ' ')}」会被 IG / FB 挡住：${z.join('、')}`] : []
    })
}
