// What is different on a Mac and on a Windows computer: where the tools are, how
// they are installed, and that Windows refuses to rename a file somebody is reading.

import { existsSync, readdirSync } from 'node:fs'
import { rename as move } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const WIN = process.platform === 'win32'
export const MAC = process.platform === 'darwin'

const home = os.homedir()
const winget = path.join(process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), 'Microsoft', 'WinGet')
const ls = (d: string) => {
  try {
    return readdirSync(d)
  } catch {
    return []
  }
}
/** winget only puts a tool on the PATH of windows opened later */
const fromWinget = () =>
  ls(path.join(winget, 'Packages'))
    .filter((p) => /^(Gyan\.FFmpeg|astral-sh\.uv)/i.test(p))
    .map((p) => path.join(winget, 'Packages', p))
    .flatMap((p) => [p, ...ls(p).map((d) => path.join(p, d, 'bin'))])

const given = Object.entries(process.env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? ''
// an app started from the Dock or the desktop has almost no PATH
const PATHS = [
  ...new Set(
    WIN
      ? [...given.split(path.delimiter), path.join(home, '.local', 'bin'), path.join(winget, 'Links'), ...fromWinget()]
      : [path.join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', ...given.split(path.delimiter), '/usr/bin', '/bin'],
  ),
].filter(Boolean)

// Windows calls it Path: two of them would be one too many
export const ENV: NodeJS.ProcessEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH')), PATH: PATHS.join(path.delimiter) }

export function tool(name: string): string | null {
  for (const p of PATHS) {
    const f = path.join(p, WIN ? `${name}.exe` : name)
    if (existsSync(f)) return f
  }
  return null
}

export const HOW = WIN ? { ffmpeg: 'winget install Gyan.FFmpeg', uv: 'winget install astral-sh.uv' } : { ffmpeg: 'brew install ffmpeg', uv: 'brew install uv' }

/** put a finished file in its place */
export async function rename(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++)
    try {
      return await move(from, to)
    } catch (e) {
      if (!WIN || i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
      await new Promise((ok) => setTimeout(ok, 25 + i * 15))
    }
}
