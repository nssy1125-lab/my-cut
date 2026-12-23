// 一个风格要什么材料。App 在建项目之前先看一次，服务器收的时候再看一次。

/** talk：讲话的影片接上主轨；voice：录音或影片，配图片；clips：一批片段，风格自己排 */
export type Input = 'talk' | 'voice' | 'clips'
export interface Needs {
  input: Input
  /** 项目画面，例如 1920x1080 */
  size: string
  /** 卡片上给学员看的一句：要准备什么 */
  need?: string
  min?: { video?: number; image?: number }
}

export const kindOf = (name: string): 'video' | 'audio' | 'image' | undefined =>
  /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(name) ? 'video' : /\.(mp3|wav|m4a|aac|flac|ogg|aiff?)$/i.test(name) ? 'audio' : /\.(png|jpe?g|webp|heic|gif)$/i.test(name) ? 'image' : undefined

export const count = (names: string[]) => {
  const n = { video: 0, audio: 0, image: 0 }
  for (const x of names) {
    const k = kindOf(x)
    if (k) n[k]++
  }
  return n
}

/** 缺什么，一句话；够了就没有 */
export function lacking(s: Needs, have: { video: number; audio: number; image: number }): string | undefined {
  const video = s.min?.video ?? (s.input === 'voice' ? 0 : 1)
  if (s.input === 'voice' && have.video + have.audio < 1) return '这个风格要一段录音（或影片），里面没有'
  if (have.video < video) return video > 1 ? `这个风格要至少 ${video} 段影片，现在只有 ${have.video} 段` : '这个风格要你的影片，里面没有影片'
  const image = s.min?.image ?? 0
  if (have.image < image) return `这个风格要至少 ${image} 张照片，现在只有 ${have.image} 张。照片和影片一起拖进来`
}
