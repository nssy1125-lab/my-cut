// The app keeps a browser profile for every filming job the command line gives it.
// The profile lives inside that job's own folder and goes with it. What a job that
// was cut off (or an older version) left behind is swept up by the next run.

import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'

/** `mycut-cli-<pid>` (older versions) and `mycut-cli-<pid>-XXXXXX`: nothing else is touched */
const JOB = /^mycut-cli-(\d+)(-[A-Za-z0-9]{6})?$/

/** where a job keeps the number of the app it started */
export const APP_PID = 'app.pid'

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // there but somebody else's counts as alive
    return (e as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

/** is the command line exporting or drawing something right now? */
export async function working(tmp: string): Promise<boolean> {
  return (await readdir(tmp).catch(() => [])).some((name) => {
    const m = JOB.exec(name)
    return !!m && alive(Number(m[1]))
  })
}

/** remove the folders of jobs that are over, for at most `ms`; how many went */
export async function sweep(tmp: string, ms = Infinity): Promise<number> {
  const until = Date.now() + ms
  let gone = 0
  for (const name of await readdir(tmp).catch(() => [])) {
    const m = JOB.exec(name)
    if (!m || alive(Number(m[1]))) continue
    if (Date.now() >= until) break
    const dir = path.join(tmp, name)
    const app = Number(await readFile(path.join(dir, APP_PID), 'utf8').catch(() => ''))
    if (app > 0 && alive(app)) continue
    // Windows may still hold a file: the next run gets it
    await rm(dir, { recursive: true, force: true }).then(() => gone++, () => {})
  }
  return gone
}
