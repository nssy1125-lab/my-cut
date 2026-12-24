// 拖进来的材料，照风格要的样子放进项目。原档只读。

import { execFile } from 'node:child_process'
import { constants, existsSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { TALKING } from '../shared/voice'
import { duration, insert, q, type Asset, type Project } from '../shared/model'
import { kindOf, type Needs } from '../shared/needs'
import { assetFor, need, probe } from './media'
import { ENV, MAC } from './os'

const run = promisify(execFile)

/** 不盖掉已经有的档 */
function free(folder: string, name: string): string {
  const { name: base, ext } = path.parse(name)
  let f = path.join(folder, name)
  for (let i = 2; existsSync(f); i++) f = path.join(folder, `${base}-${i}${ext}`)
  return f
}
async function into(dir: string, sub: string, name: string): Promise<string> {
  const folder = path.join(dir, sub)
  await mkdir(folder, { recursive: true })
  return free(folder, name)
}

/** 录音变成黑画面的影片，主轨才放得下；画面跟声音一样长 */
async function blackFilm(dir: string, file: string, p: Project): Promise<string> {
  const out = await into(dir, 'media', `${path.parse(file).name}.mp4`)
  const { dur } = await probe(file)
  await run(need('ffmpeg'), ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', `color=black:s=${p.width}x${p.height}:r=${p.fps}`, '-i', file, '-map', '0:v', '-map', '1:a', '-t', String(dur), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out], { env: ENV, windowsHide: true })
  return out
}

/** 照片放进 photos/；iPhone 的 HEIC 卡片画不出来，顺手转成 JPG */
async function photo(dir: string, file: string): Promise<string> {
  const heic = /\.heic$/i.test(file)
  const out = await into(dir, 'photos', heic ? `${path.parse(file).name}.jpg` : path.basename(file))
  if (!heic) await copyFile(file, out, constants.COPYFILE_FICLONE)
  else if (MAC) await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', file, '--out', out])
  else await run(need('ffmpeg'), ['-v', 'error', '-nostdin', '-i', file, '-frames:v', '1', '-q:v', '2', out], { env: ENV, windowsHide: true })
  return out
}

/** 放好以后的项目。talk / voice 接上主轨；clips 复制进 clips/，主轨留空给风格自己排 */
export async function intake(dir: string, project: Project, s: Needs, paths: string[]): Promise<Project> {
  const added: Asset[] = []
  const onMain: Asset[] = []
  let n = 0
  for (const given of paths) {
    let file = path.resolve(given)
    const kind = kindOf(file)
    if (kind === 'image') file = await photo(dir, file)
    else if (s.input === 'clips' && kind === 'video') {
      const to = await into(dir, 'clips', `c${String(++n).padStart(2, '0')}${path.extname(file).toLowerCase()}`)
      await copyFile(file, to, constants.COPYFILE_FICLONE)
      file = to
    } else if (s.input === 'voice' && kind === 'audio') file = await blackFilm(dir, file, project)
    const a = await assetFor(dir, file, s.input === 'clips' && kind === 'video' ? path.basename(file) : path.basename(given))
    const talking = s.input !== 'clips' && a.kind === 'video'
    added.push(talking ? { ...a, speech: true } : a)
    if (talking) onMain.push(a)
  }
  let p: Project = { ...project, assets: { ...project.assets, ...Object.fromEntries(added.map((a) => [a.id, a])) } }
  for (const a of onMain) p = insert(p, 'main', { id: `main-${a.id}`, type: 'media', asset: a.id, start: duration(p), in: 0, dur: q(p, a.dur! - 0.05), voice: { ...TALKING } })
  return p
}
