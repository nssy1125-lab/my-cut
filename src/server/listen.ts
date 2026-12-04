// Turning a wav into words with Whisper, on this computer. An Apple chip has its own
// fast version with the big model; everywhere else the processor does it with a
// smaller one, which is several times faster and hears names a little worse.

import { execFile } from 'node:child_process'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { ENV, HOW, MAC, tool } from './os'
import { Refused } from './store'

const run = promisify(execFile)

const PY = `import json, sys, wave
import numpy as np
from faster_whisper import WhisperModel
wav, out, model, lang = sys.argv[1:5]
# read here: faster-whisper's own reader breaks with newer versions of PyAV
with wave.open(wav) as f:
    sound = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768
segments, _ = WhisperModel(model, device="cpu", compute_type="int8").transcribe(sound, language=lang, word_timestamps=True, condition_on_previous_text=False)
json.dump({"segments": [{"words": [{"word": w.word, "start": w.start, "end": w.end} for w in s.words or []]} for s in segments]}, open(out, "w", encoding="utf-8"), ensure_ascii=False)
`

export const canListen = () => !!tool('uv')

/** base.wav in, the words of it out */
export async function listen(base: string, language: string): Promise<{ word: string; start: number; end: number }[]> {
  const uv = tool('uv')
  if (!uv) throw new Refused(`自动听写要先装 uv（终端机：${HOW.uv}）`)
  const opts = { env: { ...ENV, PYTHONUTF8: '1', HF_HUB_DISABLE_SYMLINKS_WARNING: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1' }, maxBuffer: 1 << 26, windowsHide: true }
  try {
    if (MAC && process.arch === 'arm64')
      await run(uv, ['tool', 'run', '--from', 'mlx-whisper', 'mlx_whisper', `${base}.wav`, '--model', process.env.MYCUT_WHISPER ?? 'mlx-community/whisper-large-v3-mlx', '--language', language, '--word-timestamps', 'True', '--condition-on-previous-text', 'False', '--output-format', 'json', '--output-dir', path.dirname(base), '--output-name', path.basename(base)], opts)
    else {
      await writeFile(`${base}.py`, PY)
      await run(uv, ['run', '--no-project', '--python', '3.12', '--with', 'faster-whisper==1.2.*', 'python', `${base}.py`, `${base}.wav`, `${base}.json`, process.env.MYCUT_WHISPER ?? 'large-v3-turbo', language], opts)
    }
    const j = JSON.parse(await readFile(`${base}.json`, 'utf8')) as { segments: { words?: { word: string; start: number; end: number }[] }[] }
    return j.segments.flatMap((s) => s.words ?? [])
  } finally {
    for (const x of ['.json', '.py']) await unlink(base + x).catch(() => {})
  }
}
