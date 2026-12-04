// The replay films itself: the picture of this page and the sound of the player go into
// one recording, and the server turns that into <project>/out/<name>_重播_v1.mp4.

import { api, q } from './api'

let picture: MediaStream | null = null

/** has to come straight from a click. In the App it films this window only; a browser asks first */
export async function askPicture() {
  dropPicture()
  picture = await navigator.mediaDevices.getDisplayMedia({
    // the same names for every browser; the ones it does not know are left out
    video: { frameRate: { ideal: 30, max: 30 }, width: { ideal: Math.round(innerWidth * devicePixelRatio) }, height: { ideal: Math.round(innerHeight * devicePixelRatio) }, cursor: 'never' } as MediaTrackConstraints,
    audio: false,
    preferCurrentTab: true,
  } as DisplayMediaStreamOptions)
}
export const takePicture = () => {
  const p = picture
  picture = null
  return p
}
export const dropPicture = () => takePicture()?.getTracks().forEach((t) => t.stop())

export interface Film {
  /** stop and save; the path of the film */
  save: (folder: string, name: string, part?: { x: number; y: number; w: number; h: number }) => Promise<string>
  /** stop, keep nothing */
  drop: () => void
}

export function film(pic: MediaStream, sound: MediaStream): Film {
  const s = new MediaStream([...pic.getVideoTracks(), ...sound.getAudioTracks()])
  const type = ['video/mp4;codecs=avc1.640034,mp4a.40.2', 'video/mp4;codecs=avc1.640034,opus', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
  const r = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 30_000_000, audioBitsPerSecond: 256_000 })
  const parts: Blob[] = []
  let failed = ''
  r.ondataavailable = (e) => void (e.data.size && parts.push(e.data))
  r.onerror = (e) => (failed = (e as ErrorEvent).error?.message ?? '录影停了')
  const ended = new Promise<void>((ok) => (r.onstop = () => ok()))
  r.start(1000)
  const stop = async () => {
    if (r.state !== 'inactive') r.stop()
    await ended
    for (const t of s.getTracks()) t.stop()
  }
  return {
    save: async (folder, name, part) => {
      await stop()
      if (failed || !parts.length) throw new Error(failed || '什么都没有录到')
      const at = part ? `&part=${[part.x, part.y, part.w, part.h].map((n) => n.toFixed(5)).join(',')}` : ''
      return (await api<{ path: string }>(`replay?p=${q(folder)}&name=${q(name)}${at}`, { body: new Blob(parts) })).path
    },
    drop: () => void stop(),
  }
}
