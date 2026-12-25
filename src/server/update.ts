// A newer version: is there one, and getting it. The app is built on this computer from
// the downloaded folder (see build.mjs, which writes down where that is and what it was
// built from), so an update is what the install guide says: pull, then install again.
// Only a plain, older copy of what is online is ever updated: a version somebody has
// changed is left alone, and nobody is asked for a password.

import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENV, MAC, WIN } from './os'
import { HOME_DIR, Refused } from './store'

/** what build.mjs left beside the program */
export interface Built {
  commit: string
  /** the downloaded folder */
  from: string
  /** where the node that built it is: an app started from the Dock cannot find every node */
  node: string
}
const read = <T,>(f: string): T | null => {
  try {
    return JSON.parse(readFileSync(f, 'utf8')) as T
  } catch {
    return null
  }
}
const HERE = path.dirname(fileURLToPath(import.meta.url))
export const built = (dist = HERE): Built | null => {
  const b = read<Built>(path.join(dist, 'built.json'))
  return b?.commit && b.from && existsSync(path.join(b.from, '.git')) ? b : null
}

export const SENTENCE = '帮我更新 MY CUT：到我用户文件夹里的 my-cut，git pull，再按 INSTALL.md 的「更新」那段重新安装。'

function env(b: Built): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _, ...rest } = ENV
  return { ...rest, PATH: [b.node, ENV.PATH].filter(Boolean).join(path.delimiter), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
}

/** run it to the end; what it printed, or an error with its last lines */
function run(b: Built, cmd: string, args: string[], o: { ms?: number; onLine?: (s: string) => void } = {}): Promise<string> {
  return new Promise((ok, no) => {
    const c = spawn(cmd, args, { cwd: b.from, env: env(b), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let all = ''
    const hear = (s: string) => {
      all += s
      for (const l of s.split('\n')) if (l.trim()) o.onLine?.(l.trim())
    }
    c.stdout.setEncoding('utf8').on('data', hear)
    c.stderr.setEncoding('utf8').on('data', hear)
    const timer = o.ms ? setTimeout(() => c.kill('SIGKILL'), o.ms) : undefined
    c.on('error', (e) => (clearTimeout(timer), no(e)))
    c.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) ok(all.trim())
      else no(new Error(all.trim().split('\n').slice(-6).join('\n') || `${cmd} 停掉了（${code}）`))
    })
  })
}
const git = (b: Built, args: string[], ms = 20_000) => run(b, 'git', args, { ms })
const yes = (p: Promise<unknown>) => p.then(() => true, () => false)

/** the commit online that this copy can move on to; null: up to date, offline, or a version of its own */
export async function newer(b: Built): Promise<string | null> {
  const there = /^([0-9a-f]{40})\s/.exec(await git(b, ['ls-remote', 'origin', 'refs/heads/main']).catch(() => ''))?.[1]
  if (!there || there === b.commit) return null
  if (!(await yes(git(b, ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main'], 180_000)))) return null
  const older = (c: string) => yes(git(b, ['merge-base', '--is-ancestor', c, there]))
  return (await older(b.commit)) && (await older('HEAD')) ? there : null
}

const DAY = 86_400_000
/** the same, asked at most twice a day however many chats are open */
export async function newerToday(b: Built, now = Date.now()): Promise<string | null> {
  const f = path.join(HOME_DIR, 'update.json')
  const was = read<{ at: number; commit: string; found: string | null }>(f)
  if (was?.commit === b.commit && now - was.at < DAY / 2 && now >= was.at) return was.found
  const found = await newer(b)
  await mkdir(HOME_DIR, { recursive: true }).then(() => writeFile(f, JSON.stringify({ at: now, commit: b.commit, found }))).catch(() => {})
  return found
}

/** bring the downloaded folder up to date; nothing of the owner's is thrown away */
export async function pull(b: Built): Promise<void> {
  try {
    await git(b, ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main'], 600_000)
  } catch {
    throw new Refused('下载不到新版，看看网络，再试一次。')
  }
  try {
    await git(b, ['merge', '--ff-only', '--quiet', 'refs/remotes/origin/main'], 120_000)
  } catch {
    throw new Refused(`「${b.from}」里面有改过的档案，不能自己更新（没有动到它们）。把这句贴给 Claude 或 Codex：\n${SENTENCE}`)
  }
}

const STEP = /^\d\/\d\s*(.+)/
const steps = (tell: (s: string) => void) => (l: string) => {
  const m = STEP.exec(l)
  if (m) tell(m[1])
}
const script = (b: Built, args: string[], tell: (s: string) => void) =>
  (WIN
    ? run(b, 'powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(b.from, 'install.ps1'), ...args], { onLine: steps(tell) })
    : run(b, '/bin/bash', ['install.sh', ...args], { onLine: steps(tell) })
  ).catch((e: Error) => {
    throw new Refused(e.message)
  })

/** the whole update at once, for the command line and the chat: the window has to be closed */
export async function updateNow(b: Built, tell: (s: string) => void): Promise<boolean> {
  if (!(await newer(b))) return false
  tell('下载新版')
  await pull(b)
  await script(b, [], tell)
  return true
}

/** on a Mac the new app is built beside the old one, which can be used meanwhile */
function staged(b: Built): string | null {
  const release = path.join(b.from, 'release')
  if (!MAC || !existsSync(release)) return null
  for (const d of readdirSync(release)) {
    const x = d.startsWith('mac') && read<Built>(path.join(release, d, 'MY CUT.app/Contents/Resources/app/dist/built.json'))
    if (x) return x.commit
  }
  return null
}

export interface News {
  state: 'none' | 'new' | 'working' | 'ready' | 'failed'
  /** what it is doing, or what went wrong */
  note: string
  /** the app has to close for the whole update (Windows) */
  closes: boolean
}

/** the update as the window shows it */
export class Updater {
  private at: News = { state: 'none', note: '', closes: WIN }
  private found: string | null = null
  constructor(
    private b: Built | null,
    private o: { quit: () => void; busy: () => Promise<boolean> },
  ) {}

  get news() {
    return this.at
  }
  private set(state: News['state'], note = '') {
    this.at = { ...this.at, state, note }
  }
  async look() {
    if (!this.b || !['none', 'new'].includes(this.at.state)) return
    const found = await newer(this.b)
    if (!['none', 'new'].includes(this.at.state) || !found) return
    this.found = found
    this.set(staged(this.b) === found ? 'ready' : 'new')
  }
  /** Mac: download and build while the app stays open. Windows: download, then close and let the installer open it again */
  async start() {
    if (!this.b || !this.found || !['new', 'failed'].includes(this.at.state)) throw new Refused('现在没有新版')
    if (WIN) await this.free()
    this.set('working', '下载新版')
    // it takes minutes: whoever asked looks at `news` meanwhile
    void this.work(this.b).catch((e: Error) => this.set('failed', e.message))
  }
  private async work(b: Built) {
    await pull(b)
    if (WIN) return this.leave()
    await script(b, ['--build'], (s) => this.set('working', s))
    this.set('ready')
  }
  /** Mac: put the new app in place of this one and open it */
  async reopen() {
    if (!this.b || this.at.state !== 'ready') throw new Refused('新版还没准备好')
    await this.free()
    this.leave()
  }
  private async free() {
    if (await this.o.busy()) throw new Refused('MY CUT 还在导出或做事。等它做完，再按一次。')
  }
  /** the installer waits until this program is gone, and opens the app again whatever happens */
  private leave() {
    const b = this.b!
    const pid = String(process.pid)
    // a window of its own on Windows, so that the minutes it takes can be seen
    const c = WIN
      ? spawn('cmd.exe', ['/d', '/c', `start "MY CUT" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${path.join(b.from, 'install.ps1')}" -Reopen ${pid}`], { cwd: b.from, env: env(b), detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true })
      : spawn('/bin/bash', ['install.sh', '--swap', pid], { cwd: b.from, env: env(b), detached: true, stdio: 'ignore' })
    c.on('error', (e) => this.set('failed', e.message))
    c.on('spawn', () => {
      c.unref()
      setTimeout(this.o.quit, 300)
    })
  }
}
