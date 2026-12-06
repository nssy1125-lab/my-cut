// A film of any kind into the one the editor plays: upright, ordinary colours, the
// project's frame rate, a key frame every half second.

import { readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { ffmpeg, type Probe } from './media'
import { MAC, rename } from './os'

type Make = (args: (f: string) => string[], cwd?: string) => Promise<string>

const SDR = 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709'
const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart']

/** the same colours as SDR, worked out once for a grid of them: many times less work than for every dot */
let cube: Promise<string> | null = null
async function makeCube(): Promise<string> {
  const f = path.join(os.tmpdir(), 'mycut-hlg-1.cube')
  const raw = `${f}.${process.pid}`
  await ffmpeg(['-f', 'lavfi', '-i', 'haldclutsrc=level=8:r=1', '-frames:v', '1', '-vf', `format=gbrp16le,setparams=range=pc:color_primaries=bt2020:color_trc=arib-std-b67:colorspace=gbr,${SDR}:m=gbr:r=pc,format=gbrp16le,format=rgb48le`, '-f', 'rawvideo', raw])
  const b = await readFile(raw)
  let s = 'LUT_3D_SIZE 64\n'
  for (let i = 0; i < 64 ** 3; i++) s += `${[0, 2, 4].map((o) => (b.readUInt16LE(i * 6 + o) / 65535).toFixed(5)).join(' ')}\n`
  await writeFile(raw, s)
  await rename(raw, f)
  return f
}

/** more than 8 bits worth keeping: log footage and the like (HDR is turned into ordinary colours anyway) */
export const deep = (info: Probe) => info.bits > 8 && !info.hdr

/**
 * For 10-bit footage: log keeps its numbers (a LUT expects them) but is read with the usual
 * sums for brightness and colour, ending in 10-bit 4:2:0.
 */
function tenBit(info: Probe): string {
  const m = info.matrix === 'bt2020c' ? '2020_cl' : info.matrix === 'bt2020nc' ? '2020_ncl' : info.matrix === 'bt470bg' || info.matrix === 'smpte170m' ? '170m' : null
  if (!m && !info.full) return 'format=yuv420p10le'
  return `format=yuv420p10le,zscale=${m ? `min=${m}:` : ''}m=709:rin=${info.full ? 'pc' : 'tv'}:r=tv,format=yuv420p10le`
}

/** the size the playing copy has: half again the project's, never larger than the film */
export function playSize(info: Probe, maxW: number, maxH: number): [number, number] {
  const k = Math.min(1, Math.max(maxW / info.width!, maxH / info.height!))
  const even = (x: number) => Math.max(2, Math.round((x * k) / 2) * 2)
  return [even(info.width!), even(info.height!)]
}

/**
 * How the playing copy is made; a copy made another way is made again once. 2: much less
 * squeezed (faces were blotchy at 6 Mb/s, the film is drawn from this copy), 10 bits for log.
 */
export const PLAY_VERSION = 2

export async function picture(src: string, info: Probe, o: { fps: number; maxW: number; maxH: number; box: string }, make: Make): Promise<{ file: string; bits: number }> {
  const g = ['-g', String(Math.round(o.fps / 2)), '-bf', '0']
  const ten = deep(info)
  const lut = info.hlg ? await (cube ??= makeCube()) : null
  // the name alone: ffmpeg's filters cannot read C:\
  const cwd = lut ? path.dirname(lut) : undefined
  const colours = ten
    ? `${tenBit(info)},`
    : lut
      ? `setparams=range=tv:color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc,zscale=m=gbr:r=pc,format=gbrpf32le,lut3d=${path.basename(lut)}:interp=tetrahedral,setparams=range=pc:color_primaries=bt709:color_trc=bt709:colorspace=gbr,zscale=m=bt709:r=tv,`
      : info.hdr
        ? `${SDR}:m=bt709:r=tv,`
        : ''

  // a Mac has a chip for reading and writing film
  if (MAC && info.turn !== null && ['h264', 'hevc', 'prores'].includes(info.codec ?? '')) {
    const [w, h] = playSize(info, o.maxW, o.maxH)
    // the size before it is turned upright
    const [sw, sh] = info.turn % 2 ? [h, w] : [w, h]
    const turn = ['', ',transpose=1', ',hflip,vflip', ',transpose=2'][info.turn]
    const read = ['-hwaccel', 'videotoolbox', '-hwaccel_output_format', 'videotoolbox_vld', '-display_rotation', '0', '-i', src, '-an']
    try {
      if (ten)
        // 10 bits and more of them, so a flat log picture can be pulled apart without steps or blocks
        return {
          file: await make((f) => [...read, '-vf', `fps=${o.fps}:start_time=0,scale_vt=w=${sw}:h=${sh},hwdownload,format=p010le,${colours.slice(0, -1)}${turn},format=p010le`, '-c:v', 'hevc_videotoolbox', '-profile:v', 'main10', '-q:v', '82', '-tag:v', 'hvc1', ...g, ...TAGS, f], cwd),
          bits: 10,
        }
      return {
        file: await make((f) => [...read, '-vf', `fps=${o.fps}:start_time=0,scale_vt=w=${sw}:h=${sh},hwdownload,format=${info.hdr ? 'p010le,format=yuv420p10le' : 'nv12|p010le'},${colours}format=yuv420p${turn}`, '-c:v', 'h264_videotoolbox', '-profile:v', 'high', '-q:v', '88', ...g, ...TAGS, f], cwd),
        bits: 8,
      }
    } catch {
      // an odd film: the processor can read anything
    }
  }
  return { file: await make((f) => ['-i', src, '-an', '-vf', `fps=${o.fps}:start_time=0,${o.box},${colours}format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', ...g, ...TAGS, f], cwd), bits: 8 }
}

/**
 * Frames `from`..`to` of the playing copy (counted at the project's frame rate), made again
 * from the original with all its bits: raw 10-bit 4:2:0, upright, at the playing copy's size.
 */
export function deepFrames(src: string, info: Probe, o: { fps: number; maxW: number; maxH: number; from: number; to: number }) {
  const [w, h] = playSize(info, o.maxW, o.maxH)
  // a second early, so the first wanted frame is picked the same way as in the playing copy
  const early = Math.max(0, o.from - Math.round(o.fps))
  const args = [
    ...(MAC ? ['-hwaccel', 'videotoolbox'] : []),
    ...(early ? ['-ss', String(early / o.fps)] : []),
    '-i', src, '-an',
    '-vf', `fps=${o.fps}:start_time=0,trim=start_frame=${o.from - early},scale=${w}:${h}:flags=lanczos,${tenBit(info)}`,
    '-frames:v', String(o.to - o.from + 1),
    '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', 'pipe:1',
  ]
  return { w, h, args }
}
