// 装风格：把下载的 zip、文件夹拖进来，或按钮选。装到学员自己的 styles，装过不一样的版本先问。

import { useState, type ReactNode } from 'react'
import type { Item, Result } from '../server/install'
import { api, q } from './api'
import { forgetFonts } from './render'

const native = () => (window as unknown as { mycutApp?: { pathOf: (f: File) => string } }).mycutApp

/** 拖进来的东西分开：风格包（zip、文件夹、SKILL.md）和其他档案。一定要在 drop 当下叫 */
export function sortDrop(d: DataTransfer): { packs: File[]; rest: File[] } {
  const folders = new Set([...d.items].map((i) => i.webkitGetAsEntry?.()).filter((e) => e?.isDirectory).map((e) => e!.name))
  const packs: File[] = []
  const rest: File[] = []
  for (const f of d.files) (folders.has(f.name) || /\.zip$/i.test(f.name) || f.name === 'SKILL.md' ? packs : rest).push(f)
  return { packs, rest }
}

type State = { busy: true } | { busy?: false; result?: Result; bad?: string; paths: string[] }

const names = (l: Item[]) => l.map((x) => `「${x.name}」${x.other ? '（别人的风格）' : ''}`).join('、')

/** `add` takes dropped files; `choose` opens the app's own dialog; `view` is the dialog that says what happened */
export function useInstall(done: (fresh: string[]) => void): { add: (items: (File | string)[]) => void; choose: () => Promise<boolean>; view: ReactNode } {
  const [s, setS] = useState<State | null>(null)
  const put = async (paths: string[], replace: string[] = []) => {
    setS({ busy: true })
    try {
      const result = await api<Result>('styles-install', { json: { paths, replace } })
      forgetFonts()
      setS({ result, paths })
      done(result.installed.map((x) => x.id))
    } catch (e) {
      setS({ bad: (e as Error).message, paths })
    }
  }
  const add = async (items: (File | string)[]) => {
    setS({ busy: true })
    try {
      const paths: string[] = []
      for (const f of items) {
        const on = typeof f === 'string' ? f : native()?.pathOf(f)
        if (on) paths.push(on)
        // in a browser there is no path: only a zip can be sent as it is
        else paths.push((await api<{ path: string }>(`style-upload?name=${q((f as File).name)}`, { method: 'PUT', body: f as File })).path)
      }
      await put(paths)
    } catch (e) {
      setS({ bad: (e as Error).message, paths: [] })
    }
  }
  const choose = async () => {
    if (!native()) return false
    const { paths } = await api<{ paths: string[] }>('pick-style', { method: 'POST' })
    if (paths.length) await put(paths)
    return true
  }
  const close = () => !s?.busy && setS(null)
  const r = s && !s.busy ? s.result : undefined
  const fine = r ? [...r.installed, ...r.same] : []
  const view = s && (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }} onDragOver={(e) => { e.preventDefault(); e.stopPropagation() }} onDrop={(e) => { e.preventDefault(); e.stopPropagation() }}>
      <div className="dialog" role="dialog" aria-label="装风格" aria-busy={s.busy}>
        {s.busy ? (
          <>
            <h2>正在装风格…</h2>
            <p className="tip">大的压缩包要几秒。</p>
          </>
        ) : (
          <>
            <h2>{r?.exists.length ? '这个风格装过了' : r?.installed.length ? '装好了' : r?.same.length ? '本来就装好了' : '没有装成'}</h2>
            {!!r?.installed.length && <p>{names(r.installed)}{r.exists.length ? ' 装好了。' : ''}</p>}
            {!!r?.same.length && <p className="tip">{names(r.same)} 已经是这个版本。</p>}
            {!!r?.exists.length && <p>{names(r.exists)} 装过了，这次的版本不一样。要换成新的吗？旧的会留一份备份。</p>}
            {!!r?.backups.length && <p className="tip">旧版备份在 my-cut 的 styles-backup 里面。</p>}
            {fine.some((x) => x.other) && <p className="tip">别人的风格第一次用，AI 会先看它里面写什么，MY CUT 做不到的会先跟你讲。</p>}
            {r?.problems.map((p) => <p key={p} className="warn">{p}</p>)}
            {s.bad && <p className="warn">{s.bad}</p>}
            <div className="buttons">
              {r?.exists.length ? (
                <>
                  <button autoFocus onClick={close}>不换</button>
                  <button className="primary" onClick={() => void put(s.paths, r.exists.map((x) => x.id))}>换成新的</button>
                </>
              ) : (
                <button className="primary" autoFocus onClick={close}>好</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
  return { add: (items) => void add(items), choose, view }
}
