// Waiting for the app to finish a job. It writes its answer to a file and should then
// leave; on a busy computer it has been seen to stay for many minutes, so the answer
// is what counts, not the exit.

import type { ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'

const whole = (text: string) => {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** the answer in `file` (undefined: it left without one). `what` names the job if it has to be stopped */
export function answer(c: ChildProcess, file: string, o: { what: string; onLine: (line: string) => void; grace?: number; idle?: number }): Promise<string | undefined> {
  const { grace = 5000, idle = 600_000 } = o
  const read = () => readFile(file, 'utf8').catch(() => '')
  return new Promise((ok, no) => {
    let heard = Date.now()
    let written = 0
    let last = ''
    let over = false
    const done = (e?: Error) => {
      if (over) return
      over = true
      clearInterval(tick)
      // a helper the app started may still hold the pipe
      c.stderr?.destroy()
      if (e) no(e)
      else void read().then((t) => ok(t || undefined))
    }
    c.stderr?.on('data', (b: Buffer) => {
      heard = Date.now()
      for (const l of b.toString().split('\n').filter(Boolean)) o.onLine((last = l))
    })
    const tick = setInterval(async () => {
      if (!written && whole(await read())) written = Date.now()
      if (over) return
      if (written && Date.now() - written > grace) {
        c.kill('SIGKILL')
        done()
      } else if (!written && Date.now() - heard > idle) {
        c.kill('SIGKILL')
        done(new Error(`${o.what}停住了：${Math.round(idle / 60_000)} 分钟没有任何进度${/^\d+%/.test(last) ? `（停在 ${last}）` : ''}，已经停掉它。关掉别的吃电脑的程式，再跑一次。`))
      }
    }, Math.min(250, grace, idle))
    c.on('error', done)
    c.on('exit', () => done())
  })
}
