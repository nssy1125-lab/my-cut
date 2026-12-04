// Looks for a face in one small picture after another, away from the thread that plays.

import { FaceLandmarker } from '@mediapipe/tasks-vision'
import loader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasm from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import model from './face_landmarker.task?url'

export type Found = { pts: { x: number; y: number }[]; skin: [number, number, number] } | null
export type Say = { ready: true } | { failed: string } | { found: Found }

const SMALL = 640
const CHEEKS = [50, 280, 205, 425, 117, 346]
const say = (m: Say) => (self as unknown as Worker).postMessage(m)
const url = (u: string) => new URL(u, self.location.origin).href
const cv = new OffscreenCanvas(1, 1)
const g = cv.getContext('2d', { willReadFrequently: true })!

const start = FaceLandmarker.createFromOptions({ wasmLoaderPath: url(loader), wasmBinaryPath: url(wasm) }, { baseOptions: { modelAssetPath: url(model), delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1 })
start.then(
  () => say({ ready: true }),
  (e) => say({ failed: String(e?.message ?? e) }),
)

self.onmessage = async (m: MessageEvent<{ src: VideoFrame | ImageBitmap; w: number; h: number }>) => {
  const { src, w, h } = m.data
  try {
    const finder = await start
    const k = Math.min(1, SMALL / Math.max(w, h))
    const sw = Math.max(1, Math.round(w * k))
    const sh = Math.max(1, Math.round(h * k))
    if (cv.width !== sw || cv.height !== sh) Object.assign(cv, { width: sw, height: sh })
    g.drawImage(src, 0, 0, sw, sh)
    const pic = g.getImageData(0, 0, sw, sh)
    const pts = finder.detect(pic).faceLandmarks[0]
    if (!pts) return say({ found: null })
    const spots = CHEEKS.map((i) => {
      const o = (Math.min(sh - 1, Math.max(0, Math.floor(pts[i].y * sh))) * sw + Math.min(sw - 1, Math.max(0, Math.floor(pts[i].x * sw)))) * 4
      return [pic.data[o] / 255, pic.data[o + 1] / 255, pic.data[o + 2] / 255]
    })
    const middle = (c: number) => spots.map((s) => s[c]).sort((a, b) => a - b)[3]
    say({ found: { pts: pts.map((q) => ({ x: q.x, y: q.y })), skin: [middle(0), middle(1), middle(2)] } })
  } catch (e) {
    say({ failed: String((e as Error)?.message ?? e) })
  } finally {
    src.close()
  }
}
