import type { ExportOptions } from '../server/finish'
import type { Derived } from '../server/media'
import type { Config, ProjectInfo } from '../server/store'
import type { Asset, Project } from '../shared/model'

export const CLIENT = Math.random().toString(36).slice(2)

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export async function api<T>(path: string, o: { method?: string; json?: unknown; body?: BodyInit } = {}): Promise<T> {
  const method = o.method ?? (o.json !== undefined || o.body !== undefined ? 'POST' : 'GET')
  const r = await fetch(`/api/${path}`, { method, headers: method === 'GET' ? {} : { 'x-mycut': '1', 'x-client': CLIENT }, body: o.json !== undefined ? JSON.stringify(o.json) : o.body }).catch(() => {
    throw new ApiError('连不上 MY CUT，请重新打开 App', 0)
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new ApiError(j.error ?? `出错了（${r.status}）`, r.status)
  return j as T
}

export const q = encodeURIComponent
export interface Home {
  config: Config
  projects: ProjectInfo[]
  native: boolean
  tools: { ffmpeg: boolean; words: boolean; how: { ffmpeg: string; uv: string } }
}
export interface Opened {
  project: Project
  etag: string
  derived: Record<string, Derived>
  problems: string[]
  dir: string
}
export const openProject = (folder: string) => api<Opened>(`project?p=${q(folder)}`)
export interface Imported {
  assets: Asset[]
  errors: string[]
  derived: Record<string, Derived>
}
export type { Asset, Config, Derived, ExportOptions, Project, ProjectInfo }
