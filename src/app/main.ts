// The Mac / Windows app: the local server plus a window on it. With --cli it does
// one job for the command line without a window and quits.

import { app, BrowserWindow, dialog, Menu, screen, session, shell } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '../server/http'
import type { ExportOptions } from '../server/finish'
import type { CardJob } from '../server/cards'
import { ENV, HOW, MAC, rename, tool } from '../server/os'
import { config } from '../server/store'
import { sweep, working } from '../server/temp'
import { built, Updater } from '../server/update'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import type { Cut } from '../engine/cutout'
import { unsure } from '../shared/cutout'

const here = path.dirname(fileURLToPath(import.meta.url))
const job = process.argv.find((a) => a.startsWith('--cli='))?.slice(6)
const PORT = 4747

app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.commandLine.appendSwitch('force-color-profile', 'srgb')

// its own button on the taskbar, not Electron's
if (process.platform === 'win32') app.setAppUserModelId('com.mycut.app')

let port = 0
let win: BrowserWindow | null = null

const web = { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }

/** the render page in a window nobody sees */
async function renderPage(log?: (s: string) => void) {
  const w = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: web })
  w.webContents.on('console-message', (e) => log?.(e.message))
  await w.loadURL(`http://127.0.0.1:${port}/?render=1`)
  return w
}

async function ask<T>(w: BrowserWindow, call: string): Promise<T> {
  // what fails over there is carried back as words: not every error survives the trip, and
  // one that arrived empty once left the job waiting for good
  const r = (await w.webContents.executeJavaScript(`window.mycut.${call}.then((v) => ({ v }), (e) => ({ e: String(e?.message || e?.name || e) }))`)) as { v: T; e?: string }
  if (r.e !== undefined) throw new Error(/decod/i.test(r.e) ? `有一段影片解不开（档案可能坏了，或格式很特别），换个格式存一次再放进来：${r.e}` : r.e)
  return r.v
}

/** run a function of the render page in a hidden window */
async function hidden<T>(call: string, log?: (s: string) => void): Promise<T> {
  const w = await renderPage(log)
  try {
    return await ask<T>(w, call)
  } finally {
    w.destroy()
  }
}

/** take the people out of pictures: a few windows side by side, each with its own run of frames in order */
/** `all`: whoever asks only wants to know where the person is, so a rough one will do */
async function cutPeople(pairs: [string, string][], all: boolean) {
  const n = Math.max(1, Math.min(3, Math.floor(availableParallelism() / 2), Math.ceil(pairs.length / 8)))
  const size = Math.ceil(pairs.length / n)
  const found: ({ share: number; sure: number } | null)[] = pairs.map(() => null)
  let done = 0
  await Promise.all(
    Array.from({ length: n }, async (_, k) => {
      const w = await renderPage()
      try {
        for (let i = k * size; i < Math.min(pairs.length, (k + 1) * size); i++) {
          const [src, dst] = pairs[i]
          await rm(dst, { force: true })
          const r = await ask<Cut>(w, `cutFrame(${JSON.stringify((await readFile(src)).toString('base64'))}, ${i === k * size})`)
          if (r.png) {
            await writeFile(dst, Buffer.from(r.png, 'base64'))
            found[i] = { share: r.share, sure: r.sure }
          }
          // somebody is waiting: say that it is still going
          if (++done % 10 === 0 || done === pairs.length) process.stderr.write(`${Math.round((done / pairs.length) * 100)}% 抠人 ${done}/${pairs.length} 格\n`)
        }
      } finally {
        w.destroy()
      }
    }),
  )
  // a cutout with half of the person missing is worse than none: all of them or none, so that
  // nothing flickers and nobody disappears from a background that was swapped
  const rough = !all && unsure(found)
  if (rough) await Promise.all(pairs.map(([, dst], i) => found[i] && rm(dst, { force: true })))
  return { rough, files: pairs.map(([, dst], i) => (found[i] && !rough ? dst : null)) }
}

/** film a page whose movement is CSS animation, one exact moment per frame */
async function film(j: CardJob) {
  const w = new BrowserWindow({ show: false, width: 1080, height: 1920, transparent: true, frame: false, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
  const ff = tool('ffmpeg')
  if (!ff) throw new Error(`找不到 ffmpeg。请先安装（终端机：${HOW.ffmpeg}）`)
  const tmp = j.out.replace(/(\.\w+)$/, `.tmp-${process.pid}$1`)
  const enc = ['-vf', `scale=out_color_matrix=bt709:out_range=tv,format=${j.alpha ? 'yuva444p10le' : 'yuv420p'}`, ...(j.alpha ? ['-c:v', 'prores_ks', '-profile:v', '4444', '-vendor', 'apl0'] : ['-c:v', 'libx264', '-preset', 'fast', '-crf', '14']), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
  const c = spawn(ff, ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(j.fps), '-i', '-', ...enc, tmp], { env: ENV, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
  let log = ''
  c.stderr.on('data', (b: Buffer) => (log += b))
  c.stdin.on('error', () => {})
  const done = once(c, 'close')
  try {
    // nothing may move before it is filmed: something caught halfway through when it was
    // started over stayed on the picture, half written, until its own moment came
    await w.loadURL('about:blank') // the debugger answers only once a page is there
    const cdp = w.webContents.debugger
    cdp.attach('1.3')
    await cdp.sendCommand('Page.enable')
    await cdp.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `{ const s = new CSSStyleSheet(); s.replaceSync('*,*::before,*::after{animation-name:none!important}'); document.adoptedStyleSheets = [s] }` })
    await w.loadFile(j.page)
    await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false })
    await cdp.sendCommand('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    await w.webContents.executeJavaScript(`(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})))
      document.body.offsetWidth
      document.adoptedStyleSheets = []
      const all = document.getAnimations()
      all.forEach((a) => a.pause())
      window.seek = (ms) => { for (const a of all) a.currentTime = ms }
    })()`)
    for (let i = 0; i < j.frames; i++) {
      await w.webContents.executeJavaScript(`seek(${(((i + 0.5) / j.fps) * 1000).toFixed(3)})`)
      const { data } = (await cdp.sendCommand('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })) as { data: string }
      if (!c.stdin.write(Buffer.from(data, 'base64'))) await Promise.race([once(c.stdin, 'drain'), done])
    }
    c.stdin.end()
    const [code] = (await done) as [number]
    if (code) throw new Error(`ffmpeg：${log.trim().slice(-300)}`)
    await rename(tmp, j.out)
  } finally {
    c.kill()
    w.destroy()
  }
}

/** films being made for somebody else than the window */
let filming = 0
const updater = new Updater(built(), { quit: () => app.quit(), busy: async () => filming > 0 || (await working(tmpdir())) })
function lookForNews() {
  if (config().updates !== false) void updater.look().catch(() => {})
}

async function start(wanted: number) {
  const s = await serve({
    port: wanted,
    ui: path.join(here, 'ui'),
    pickFiles: async () => (await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: [{ name: '影片、图片、声音', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'gif', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'aiff', 'png', 'jpg', 'jpeg', 'webp', 'heic'] }] })).filePaths,
    // Windows cannot offer files and folders in one dialog; folders can be dragged there
    pickStyles: async () => (await dialog.showOpenDialog(win!, { title: '选下载的风格包', properties: ['openFile', 'multiSelections', ...(MAC ? ['openDirectory' as const] : [])], filters: [{ name: '风格包', extensions: ['zip', 'md'] }] })).filePaths,
    trash: (dir: string) => shell.trashItem(dir),
    pickFolder: async () => (await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] })).filePaths[0] ?? null,
    render: async (folder: string, o: ExportOptions, tl?: string) => {
      filming++
      try {
        return await hidden(`exportFolder(${JSON.stringify(folder)}, ${JSON.stringify(o)}, ${JSON.stringify(tl ?? '')})`)
      } finally {
        filming--
      }
    },
    updater: job ? undefined : updater,
  })
  port = s.port
  // the replay films its own page, nothing else on the screen
  session.defaultSession.setDisplayMediaRequestHandler((q, ok) => ok(q.frame ? { video: q.frame } : {}))
}

/** where a part of the editor gets its window: where it was, or else on the other monitor */
function place(features: string) {
  const want = Object.fromEntries(features.split(',').map((f) => f.split('='))) as Record<string, string | undefined>
  const size = { width: Math.max(240, +(want.width ?? 0) || 520), height: Math.max(200, +(want.height ?? 0) || 800) }
  const x = Number(want.left ?? NaN)
  const y = Number(want.top ?? NaN)
  // the monitor it was on may not be there today
  const there = screen.getAllDisplays().find(({ workArea: a }) => x + 60 > a.x && x + 60 < a.x + a.width && y >= a.y - 40 && y < a.y + a.height - 40)?.workArea
  if (there) {
    const height = Math.min(size.height, there.height - 30)
    return { ...size, height, x, y: Math.max(there.y, Math.min(y, there.y + there.height - height - 30)) }
  }
  const main = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()
  const a = (screen.getAllDisplays().find((d) => d.id !== main.id) ?? main).workArea
  const width = Math.min(size.width, a.width)
  const height = Math.min(size.height, a.height - 30)
  return { width, height, x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2) }
}
const parts = new Set<BrowserWindow>()

function open() {
  win = new BrowserWindow({ width: 1500, height: 950, minWidth: 1080, minHeight: 680, backgroundColor: '#131416', ...(MAC ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 17 } } : { autoHideMenuBar: true, icon: path.join(here, '..', 'build', 'icon.ico') }), title: 'MY CUT', webPreferences: web })
  win.webContents.setWindowOpenHandler(({ url, frameName, features }) => {
    if (url === 'about:blank' && frameName.startsWith('mycut-')) return { action: 'allow', overrideBrowserWindowOptions: { ...place(features), useContentSize: true, minWidth: 240, minHeight: 200, backgroundColor: '#171717', autoHideMenuBar: true, ...(MAC ? {} : { icon: path.join(here, '..', 'build', 'icon.ico') }), webPreferences: web } }
    if (/^https:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}/`)) e.preventDefault()
  })
  win.webContents.on('did-create-window', (w) => {
    parts.add(w)
    w.on('closed', () => parts.delete(w))
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
  })
  // Chromium takes its time to write down what the page keeps (how the parts are laid out)
  win.on('close', () => session.defaultSession.flushStorageData())
  win.on('closed', () => {
    win = null
    for (const w of parts) w.destroy()
  })
  void win.loadURL(`http://127.0.0.1:${port}/`)
}

function menu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(MAC ? [{ role: 'appMenu' as const }] : []),
      // undo, copy and delete belong to the editor itself, so only text fields get the system ones
      { label: '编辑', submenu: [{ role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' }] },
      { label: '显示', submenu: [{ role: 'reload', label: '重新载入', accelerator: 'CmdOrCtrl+Shift+R' }, { role: 'toggleDevTools', label: '开发者工具' }, { type: 'separator' }, { role: 'togglefullscreen', label: '全屏' }] },
      { role: 'windowMenu', label: '窗口' },
    ]),
  )
}

async function cli(j: { do: 'export' | 'stills' | 'covered' | 'cards' | 'cutout'; pairs?: [string, string][]; all?: boolean; folder: string; tl?: string; cards?: CardJob[]; zones?: boolean; options?: ExportOptions; times?: number[]; out?: string; result: string }) {
  let reply: unknown
  const tl = JSON.stringify(j.tl ?? '')
  try {
    if (j.do !== 'cards') await start(0)
    if (j.do === 'cards') {
      for (const [i, c] of j.cards!.entries()) {
        await film(c)
        process.stderr.write(`${Math.round(((i + 1) / j.cards!.length) * 100)}% 卡片 ${i + 1}/${j.cards!.length}\n`)
      }
      reply = { ok: true }
    } else if (j.do === 'cutout') reply = { ok: true, ...(await cutPeople(j.pairs!, !!j.all)) }
    else if (j.do === 'export') reply = { ok: true, ...(await hidden<object>(`exportFolder(${JSON.stringify(j.folder)}, ${JSON.stringify(j.options ?? {})}, ${tl})`, (s) => s.startsWith('@') && process.stderr.write(s.slice(1) + '\n'))) }
    else if (j.do === 'covered') reply = { ok: true, texts: await hidden<string[]>(`coveredFolder(${JSON.stringify(j.folder)}, ${tl})`) }
    else {
      const pics = await hidden<string[]>(`stillsFolder(${JSON.stringify(j.folder)}, ${JSON.stringify(j.times)}, ${!!j.zones}, ${tl})`)
      const files = pics.map((_, i) => `${j.out}${j.times![i].toFixed(2)}.png`)
      await Promise.all(pics.map((p, i) => writeFile(files[i], Buffer.from(p.split(',')[1], 'base64'))))
      reply = { ok: true, files }
    }
  } catch (e) {
    reply = { ok: false, error: String((e as Error | undefined)?.message || e || '画面处理失败').replace(/^Error: /, '') }
  }
  await writeFile(j.result, JSON.stringify(reply))
  app.exit(0)
}

if (job) {
  app.dock?.hide()
  app.on('window-all-closed', () => {}) // stay until the answer is written
  // whoever asked may be cut off: then nobody waits for an answer, and writing to them
  // would leave this app behind for good
  const asker = process.ppid
  process.stderr.on('error', () => app.exit(1))
  setInterval(() => {
    try {
      process.kill(asker, 0)
    } catch {
      app.exit(1)
    }
  }, 1000)
  // its own profile: the window may be open at the same time. Inside the job's folder,
  // which the command line removes; and no web cache, the films are on this computer
  const profile = path.join(path.dirname(job), 'profile')
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
  app.commandLine.appendSwitch('disable-http-cache')
  void app.whenReady().then(() => cli(JSON.parse(readFileSync(job, 'utf8'))))
} else if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win ? win.focus() : open()
  })
  app.on('window-all-closed', () => !MAC && app.quit())
  app.on('before-quit', () => session.defaultSession.flushStorageData())
  app.on('activate', () => !win && port && open())
  void app
    .whenReady()
    .then(() => start(PORT).catch(() => start(0)))
    .then(() => {
      menu()
      open()
      void sweep(tmpdir())
      lookForNews()
      setInterval(lookForNews, 6 * 3_600_000)
    })
    .catch((e: Error) => {
      dialog.showErrorBox('MY CUT 打不开', e.message)
      app.quit()
    })
}
