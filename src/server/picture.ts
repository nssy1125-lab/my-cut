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

export async function picture(src: string, info: Probe, o: { fps: number; maxW: number; maxH: number; box: string }, make: Make): Promise<string> {
  const g = ['-g', String(Math.round(o.fps / 2)), '-bf', '0']
  const lut = info.hlg ? await (cube ??= makeCube()) : null
  // the name alone: ffmpeg's filters cannot read C:\
  const cwd = lut ? path.dirname(lut) : undefined
  const colours = lut
    ? `setparams=range=tv:color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc,zscale=m=gbr:r=pc,format=gbrpf32le,lut3d=${path.basename(lut)}:interp=tetrahedral,setparams=range=pc:color_primaries=bt709:color_trc=bt709:colorspace=gbr,zscale=m=bt709:r=tv,`
    : info.hdr
      ? `${SDR}:m=bt709:r=tv,`
      : ''

  // a Mac has a chip for reading and writing film
  if (MAC && info.turn !== null && ['h264', 'hevc', 'prores'].includes(info.codec ?? '')) {
    const [w, h] = info.turn % 2 ? [info.height!, info.width!] : [info.width!, info.height!]
    const k = Math.min(1, Math.max(o.maxW / info.width!, o.maxH / info.height!))
    const even = (x: number) => Math.round((x * k) / 2) * 2
    const turn = ['', ',transpose=1', ',hflip,vflip', ',transpose=2'][info.turn]
    try {
      return await make(
        (f) => ['-hwaccel', 'videotoolbox', '-hwaccel_output_format', 'videotoolbox_vld', '-display_rotation', '0', '-i', src, '-an', '-vf', `fps=${o.fps}:start_time=0,scale_vt=w=${even(w)}:h=${even(h)},hwdownload,format=${info.hdr ? 'p010le,format=yuv420p10le' : 'nv12|p010le'},${colours}format=yuv420p${turn}`, '-c:v', 'h264_videotoolbox', '-profile:v', 'high', '-q:v', '70', ...g, ...TAGS, f],
        cwd,
      )
    } catch {
      // an odd film: the processor can read anything
    }
  }
  return make((f) => ['-i', src, '-an', '-vf', `fps=${o.fps}:start_time=0,${o.box},${colours}format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', ...g, ...TAGS, f], cwd)
}
