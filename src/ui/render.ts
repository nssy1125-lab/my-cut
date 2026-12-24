// what the hidden window and the command line call
import { exportFilm, stills } from '../engine/export'
import { coveredTexts } from '../engine/safe'
import { setFonts, type FontInfo } from '../engine/text'
import { filmName } from '../shared/lines'
import { duration } from '../shared/model'
import { api, openProject, type Derived, type ExportOptions, type Opened, type Project } from './api'

let fonts: Promise<void> | null = null
export const loadFonts = () => (fonts ??= api<{ fonts: FontInfo[] }>('fonts').then((r) => setFonts(r.fonts)))
/** a style just brought fonts with it: read the list again next time */
export const forgetFonts = () => void (fonts = null)

/** the moment picked as the cover, in full size, next to the finished films */
export async function cover(folder: string, p: Project, derived: Record<string, Derived>, t: number, tl: string) {
  const [pic] = await stills(folder, p, derived, [t], p.width, 'image/jpeg')
  await api(`cover?p=${encodeURIComponent(folder)}&tl=${tl}`, { method: 'PUT', body: await (await fetch(pic)).blob() })
}

/** the picture for the first page: the cover, or one second in, when the hook is on screen */
export async function poster(folder: string, p: Project, derived: Record<string, Derived>) {
  const total = duration(p)
  if (!total) return
  const [pic] = await stills(folder, p, derived, [p.cover !== undefined && p.cover < total ? p.cover : Math.min(1, total / 2)], 360, 'image/jpeg')
  await api(`poster?p=${encodeURIComponent(folder)}`, { method: 'PUT', body: await (await fetch(pic)).blob() })
}

async function open(folder: string, tl?: string) {
  const [o] = await Promise.all([openProject(folder, tl), loadFonts()])
  return o
}
const picture = (folder: string, o: Opened) => (o.line.id === o.lines[0].id ? poster(folder, o.project, o.derived).catch(() => {}) : undefined)

export const mycut = {
  async exportFolder(folder: string, o: ExportOptions, tl?: string) {
    const p = await open(folder, tl)
    await picture(folder, p)
    let last = -1
    return exportFilm(folder, p.project, p.derived, { ...o, name: o.name || filmName(p.project.name, p.line, p.lines) }, (step, f) => {
      const n = Math.round(f * 100)
      if (n >= last + 5 || n < last) console.log(`@${(last = n)}% ${step}`)
    })
  },
  async stillsFolder(folder: string, times: number[], zones = false, tl?: string) {
    const p = await open(folder, tl)
    await picture(folder, p)
    return stills(folder, p.project, p.derived, times, 540, 'image/png', zones)
  },
  /** one picture, the person taken out of it; loaded only by the job that asks */
  async cutFrame(png: string, fresh: boolean) {
    return (await import('../engine/cutout')).cutFrame(png, fresh)
  },
  async coveredFolder(folder: string, tl?: string) {
    return coveredTexts((await open(folder, tl)).project)
  },
}
