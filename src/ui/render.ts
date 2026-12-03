// what the hidden window and the command line call
import { exportFilm, stills } from '../engine/export'
import { setFonts, type FontInfo } from '../engine/text'
import { api, openProject, type ExportOptions } from './api'

let fonts: Promise<void> | null = null
export const loadFonts = () => (fonts ??= api<{ fonts: FontInfo[] }>('fonts').then((r) => setFonts(r.fonts)))

export const mycut = {
  async exportFolder(folder: string, o: ExportOptions) {
    const [p] = await Promise.all([openProject(folder), loadFonts()])
    let last = -1
    return exportFilm(folder, p.project, p.derived, o, (step, f) => {
      const n = Math.round(f * 100)
      if (n >= last + 5 || n < last) console.log(`@${(last = n)}% ${step}`)
    })
  },
  async stillsFolder(folder: string, times: number[]) {
    const [p] = await Promise.all([openProject(folder), loadFonts()])
    return stills(folder, p.project, p.derived, times)
  },
}
