# 给剪辑师和 Claude：用 MY CUT 剪片

一支片 = 一个文件夹里的 `cut.json`。App 和 `mycut` 命令改的是同一个档。窗口开着时，你改完它立刻更新；对方可以看、可以撤销、可以接着改。

## 规矩

1. **开工先看**：`mycut show <项目>`。最后有「备注」，那是对方要你改的地方。对方可能刚改过，不要照你上次记得的样子做。
2. **只改要改的**。不要从头重新生成整份时间轴，会盖掉对方手动调过的东西。
3. **不要直接写 `cut.json`**。用 `mycut` 命令或 `mycut run`，它会先检查、留历史、避免两边互相盖掉。
4. **东西要分开放**：讲话在主画面，B-roll、字幕、大字、音效、音乐各在自己的轨道。不要把字幕或音乐烧进一整支影片再导入，那样对方什么都调不了。
5. **改完看画面**：`mycut snapshot <项目> 1.5 8 20 --safe`，打开 PNG 检查，再说做好了。红色的地方会被 IG / FB 的界面挡住。
   **出片前跑 `mycut check <项目>`**，它会列出哪几条文字进了红色区域。检查的是时间轴上的文字；导入的影片里画着的字要自己看图。
6. **做完一条备注就标完成**（见下面的例子），不要删。
7. 原片只读。成片用 `mycut export`，它自己加版本号，不会盖掉旧的。

## 从原片到成片

```bash
mycut new 我的片
mycut import 我的片 ~/原片.mp4 --speech --id aroll
mycut transcribe 我的片 aroll
mycut run 我的片 start.mjs
mycut pauses 我的片
mycut words 我的片
mycut cut 我的片 12.4 15.1 30.2 31.0
mycut captions 我的片
mycut export 我的片 --share --nobgm --srt
```

`start.mjs` 把原片放上主轨道：

```js
export default (p, m) => m.insert(p, 'main', {
  id: 'a1', type: 'media', asset: 'aroll', start: 0, in: 0, dur: m.q(p, p.assets.aroll.dur - 0.05),
})
```

顺序不要换：听写 → 校对 → 剪讲错的 → 去停顿 → 字幕 → 其他东西。先上字幕再剪，字幕会断得很碎。

- **项目里已经有影片**（对方在 App 拖进去的）：跳过 `new`、`import` 和 `start.mjs`，从 `transcribe` 开始。`mycut show` 看素材编号。
- **人声美化、人声增强**：预设不开。他说要才开，用 `mycut run` 跑 `export default (p, m) => m.voiceTalking(p, { enhance: 75, boost: 100 })`，数字是强度（0–100，0 是关掉），只写一项另一项不动。
- **两种秒数**：`mycut words <项目>` 是成片的秒数，`cut`、卡片、`insert` 都用这个，每剪一次就会变，要重新看。加 `--asset` 的是素材里的秒数。
- **找讲错的**：看逐字稿里重复的半句、讲到一半重新来的句子，留最后那次完整的。不确定是讲错还是故意重复，就留着，告诉他。一次给 `cut` 好几对秒数，不要分开跑。
- **`mycut pauses` 会直接剪**，不是预览，会列出剪了哪几段。开头超过 1.5 秒没讲话会先留着：先 `mycut snapshot <项目> 0.5 1.5 3` 看，是开场画面就留，是空等就加 `--head` 再跑一次。中间有展示画面但没讲话的地方也一样，先看再剪。想保留更多呼吸：`--keep 0.2`。
- **`captions --max`** 是一行最多几个中文字宽（英文字母大约算半个）。`check` 说碰到右边按钮，就用 `--max 8` 重出，或把那一条用 `\n` 换行。
- **字幕断在奇怪的地方**：校对的时候，在该断的那个字后面加逗号（`"w": "心，"`），字幕会在那里断，逗号不会显示。

听写会听错名字和英文。先校对再出字幕：`mycut words <项目> --asset aroll --json` 存成档，改好错字（时间不要动），`mycut set-words <项目> aroll words.json`。

改的时候只改你肯定的。人名、品牌、关键字拿不准，照原样留着，列出来问他。

`mycut captions` 会换掉整条字幕轨。已经有人改过字幕，就用 `mycut run` 只改那几条。

导出：`--share` 多一个 30 MB 以内的手机版，`--nobgm` 多一个没有音乐的版本，`--srt` 多一个字幕档。不加就只有完整版。

## 一个项目几条时间线

同一支片要两三个不同的开头，或另一个画面比例，用时间线，不要另开项目。素材共用；片段、字幕、样式、封面、备注、画面大小每条各自一份。

```bash
mycut tl 我的片                              # 有哪几条
mycut tl 我的片 add "钩子 B"                  # 复制第 1 条；--from 2 复制别条，--empty 空白
mycut tl 我的片 add 方形 --size 1080x1080     # 复制并换比例
mycut cut 我的片 0 2.4 --tl "钩子 B"          # 每个命令都可以加 --tl <编号或名字>
```

- **不写 `--tl` 就是第 1 条**。`mycut show` 最上面会列出全部。他没说清楚改哪一条，先问。
- 先把共同的部分剪好，再复制，然后每条只改开头。复制之后各走各的：改一条，别条不会跟着变。要每条都改（例如改一个错字），就每条各跑一次。
- 他在窗口里改一条的时候，你可以同时改另一条，不会冲突。
- 换了比例，位置会自动收进画面里，但要自己 `snapshot` 看。动效卡片只有 9:16 的。
- 导出一次一条，文件名自动是「片名_时间线的名字」。
- 没有删除时间线的命令，要删就请他在窗口里删。

## `mycut run`：用程序改

脚本拿到现在的项目，传回新的。有错就不存，会告诉你哪里错。

```js
// edit.mjs → mycut run 我的片 edit.mjs
export default (p, m, ctx) => {
  const q = (t) => m.q(p, t)                        // 对齐整帧，所有时间都要过这个
  const said = ctx.spoken()                          // 成片里的每个字：{ w, ts, te, clip, asset }
  const at = said.find((x) => x.w.includes('OpenAI')).ts

  // B-roll 盖在讲话上面，静音，慢慢推近 5%；不能比素材长
  const len = q(Math.min(2, p.assets.b1.dur - 0.05))
  p = m.insert(p, 'broll', { id: m.uid(), type: 'media', asset: 'b1', start: q(at), dur: len, in: 0, muted: true, zoomTo: 1.05 })

  // 大字
  p = m.insert(p, 'titles', { id: m.uid(), type: 'text', style: 'title', text: '30 秒学会', hl: '30 秒', start: 0, dur: q(2) })

  // 改一条字幕
  const c = p.tracks.find((t) => t.id === 'captions').clips.find((x) => x.text.includes('gift'))
  if (c) p = m.patchClip(p, [c.id], (x) => ({ ...x, text: x.text.replace('gift', 'GIF') }))

  // 备注标完成
  return { ...p, notes: p.notes.map((n) => (n.text.includes('GIF') ? { ...n, done: true } : n)) }
}
```

| 函数 | 做什么 |
| --- | --- |
| `insert(p, 轨道, 片段)` | 放进去。主轨道会推开后面的；其他轨道找最近的空位 |
| `cutRange(p, 开始, 结束)` / `cutRanges` | 整支片剪掉一段，各轨道一起合拢，音乐不动 |
| `remove(p, [编号])` | 删除。主轨道会合拢 |
| `move(p, 编号, 开始, 轨道?)` | 搬位置；主轨道是换顺序，上面的 B-roll 和字幕跟着走 |
| `trim(p, 编号, 'l' 或 'r', 时间)` | 拉长或缩短一边 |
| `split(p, 时间, [编号]?)` | 分割 |
| `setSpeed(p, 编号, 倍数)` | 变速 |
| `patchClip(p, [编号], (c) => ({ ...c, … }))` | 改任何属性 |
| `captionsFromWords(p, 字, 宽度)` | 由文字稿做字幕片段，宽度以中文字数算 |

## 格式

时间是秒，对齐整帧。位置是像素，从画面正中央算，往右往下是正的（1080×1920 的画面：`y: 370` 在中间偏下）。`start` 是时间轴上的位置，`in` 是素材里的位置。

**轨道**：`main` 主画面（不能有空隙）、`broll`、`captions`、`titles`、`sfx`、`music`。可以加轨道；`tracks` 里越后面的画面越上层。

**画面和声音片段** `type: "media"`

| 属性 | 意思 |
| --- | --- |
| `asset` `start` `dur` `in` | 哪个素材、放哪里、多长、从素材第几秒开始 |
| `speed` | 1 = 原速 |
| `gain` `muted` `fadeIn` `fadeOut` | 音量 dB、静音、淡入淡出秒数（画面也会淡） |
| `x` `y` `scale` `rot` `opacity` | 位置、大小（1 = 刚好）、角度、透明度 0–1 |
| `fit` | `cover` 填满（默认，会裁）或 `contain` 完整显示 |
| `backdrop` | `contain` 时后面垫什么：`blur`、`black`、`none` |
| `zoomTo` | 到结尾时慢慢放大到几倍，例如 1.05 |
| `color` | 调色，见下面「调色」 |
| `beauty` | 脸，见下面「美颜」。同一个人的每一段都要一样；他没说要就不要加 |

**调色** `color`（画面片段和调节图层都有，全部可以不写）

| 属性 | 意思 |
| --- | --- |
| `exposure`（亮度）`contrast` `saturation` `vibrance`（自然饱和度）`temperature` `tint` `highlights` `shadows` `whites` `blacks` `lightsense`（光感） | −100 到 100 |
| `sharpen` `clarity` `fade` | 锐化、清晰、褪色 0–100 |
| `vignette` | 暗角 −100 到 100（负数是白边） |
| `grain` `grainSize` | 胶片颗粒 0–100，和颗粒粗细（0 细，100 像 16mm；不写是 35） |
| `halation` `halationSize` | 光晕：很亮的地方周围一圈红橙色的光，0–100，和它散开多远（不写是 40） |
| `hsl` | 八种颜色各自调：`{ "orange": { "h": 0, "s": -20, "l": 15 } }`，颜色是 `red` `orange` `yellow` `green` `cyan` `blue` `purple` `magenta`，`h` 色相（±30°）`s` 饱和度 `l` 亮度，都是 −100 到 100 |
| `lift` `gamma` `gain` `offset` | 一级色轮：暗部、中灰、亮部、偏移。`{ "x": 30, "y": -10, "l": 5 }`：`x` `y` 是圆点位置（−100 到 100，右边红、上面黄绿、左边青、下面蓝紫），`l` 是明暗 |
| `wheelMix` | 一级色轮的强度 0–100（不写是 100） |
| `log` | log 色轮：`{ "shadow": 轮, "mid": 轮, "high": 轮, "offset": 轮, "mix": 100 }`，轮的写法同上 |
| `curves` | `{ "m": [[0,0],[0.25,0.2],[0.75,0.8],[1,1]] }`，点是 0–1，`m` 亮度，`r` `g` `b` 单色 |
| `hues` | 色相饱和度曲线：`hue` `sat` `lum`（横轴是色相）、`lumSat`（横轴亮度，调饱和度）、`satSat`（横轴饱和度，调饱和度）、`satLum`（横轴饱和度，调亮度）。`[[x 0–1, 值 0–1]]`，0.5 是不变，例如 `{ "sat": [[0.6, 0.8]] }` 天空更蓝 |
| `off` | 面板上关掉的部分（`basic` `hsl` `curves` `hues` `wheels` `log`），值留着、不起作用 |
| `lut` | `{ "look": "teal-orange", "mix": 80 }`；内建的有 `teal-orange` `film` `fade` `mono` `cool` `warm` `kodak` `cyber` `vivid` `moody`。或 `{ "file": "xxx.cube" }`，档案在项目的 `.cut/luts/` |
| `local` | 只调一部分：`key`（`hue` 0–360、`width`、`sat` `lum` 范围 0–100、`soft`）和／或 `shape`（`kind` `circle` 或 `rect`，`x` `y` 中心、`w` `h` 半宽半高，都是画面的 0–1，`soft` `rot`），`invert` 反选，再写 `exposure` `contrast` `saturation` `temperature` `tint` `hue` |
| `match` | 镜头匹配算出来的 `{ "gain": [r,g,b], "add": [r,g,b] }`，不要自己写 |

10-bit 的素材（Apple Log 等）：预览档是 10-bit HEVC，出片时从原片重新读，调得很重也不会有色块。

**美颜** `beauty`（只认得出一张脸；全部可以不写，0 是不动）

| 属性 | 意思 |
| --- | --- |
| `smooth` `white` `even` `plump` `spots` `lines` `circles` `clear` | 皮肤：磨皮、美白、匀肤、丰盈、祛斑祛痘、祛法令纹、祛黑眼圈、清晰，0–100 |
| `tone` `toneMix` | 肤色：`"#d9976a"` 这样的颜色，和程度 0–100（不写是 50） |
| `fluent` `small` `slim` `jawline` `jawbone` `cheekbone` `short` `vface` | 脸型：流畅脸、小脸、瘦脸、下颌线、下颌骨、颧骨、短脸、V脸，0–100 |
| `narrow` `chin` `lower` `middle` `upper` `hairline` | 窄脸、下巴长短、下庭、中庭、上庭、发际线，−100 到 100 |
| `eyes` `bright` `eyeCorner` | 大眼、亮眼、开眼角 0–100；`eyeDist` 眼距、`eyeHeight` 眼高低、`eyeTilt` 眼倾斜 −100 到 100 |
| `nose` `noseWing` `noseTip` `noseLength` | 瘦鼻 0–100；鼻翼、鼻头、鼻子长短 −100 到 100 |
| `mouth` `mouthHeight` `smile` | 嘴巴大小、嘴高低 −100 到 100；微笑 0–100 |
| `browHeight` `browDist` `browTilt` | 眉高低、眉距、眉毛倾斜，−100 到 100 |
| `lip` `blush` `contour` + `lipMix` `blushMix` `contourMix` | 口红、腮红、修容的颜色（`"#a8141e"`）和程度（不写是 60）；`highlight` 高光 0–100；`suit` 是套装的名字 |
| `off` | 面板上关掉的部分（`skin` `tone` `shape` `features` `makeup`） |

自然一点：`{ "slim": 25, "eyes": 15, "smooth": 40, "white": 15 }`。

**调节图层** `type: "adjust"`：放在主轨道以外的画面轨道（例如「特效」），在它这段时间里调它下面所有画面的颜色，字幕在它上面就不会被调。属性：`start` `dur` `color` `opacity`（强度 0–1）`fadeIn` `fadeOut` `name`。

**文字片段** `type: "text"`

| 属性 | 意思 |
| --- | --- |
| `text` | 内容，`\n` 换行 |
| `hl` | 要变色的词，可以不写，要和 `text` 里一字不差 |
| `sub` | 下面的小字（英文） |
| `style` | `caption` 字幕、`caption-on-white` 白底录屏的黑字、`title` 大字、`label` 标签、`cta` 结尾关键字（`text` 写关键字，`sub` 写上面的小字，例如 `Comment`），或项目里自己加的 |
| `over` | 只改这一条的样式，例如 `{ "size": 120, "color": "#111111" }` |
| `x` `y` `scale` `rot` `opacity` `anim` | 位置等；`anim`：`none` `fade` `pop` `up` |

样式里的 `dim` 是还没讲到的字的颜色，写了就会讲到哪个字哪个字才亮。

想让全部字幕一起变，改 `p.styles.caption`，不要逐条改。新项目的默认样式在 `~/.mycut/config.json` 的 `styles`。

**声音**（都在 `p.audio`，新项目的默认值在括号里）

| 属性 | 意思 |
| --- | --- |
| `voice` | 讲话的素材先自动调到这个响度（−14 LUFS）。原片录得小声或大声，跟音乐的比例都一样 |
| `bgm` | 每首音乐先自动调到这个响度（−19.4 LUFS），只算用到的那一段 |
| `duck` | 讲话时音乐再降几 dB（6.3） |
| `loudness` | 整支成片的响度（−14 LUFS） |

所以讲话和音乐片段的 `gain` 平常不用写，写了就是在自动的上面再加减。音效不会自动调，照 `gain`。讲话的素材一定要有 `speech: true`（导入时加 `--speech`），不然不会对响度，音乐也不会压低。没有 `voice` / `bgm` 的旧项目照原来的音量播；想用就自己加上，并把原本的 `gain` 拿掉。

旧项目没有新的样式时：`p.styles = m.allStyles(p)`。

## 整套风格和动效卡片

`mycut look <项目> style-2` 换整套文字样式，`mycut cards` 做步骤卡、清单、输入框、留言框这些会动的卡片。怎么挑、怎么写：[styles/style-2/README.md](styles/style-2/README.md)。

风格 1、3、8、9 也是内建的，在 `styles/clean-talk`、`red-glass`、`editorial-grid`、`lifestyle`，照各自的 README.md 做。

装下载的风格包或别人的剪辑 skill：`mycut add-style <zip 或文件夹…>`（装过不一样的版本，问过主人再加 `--replace`）。别人的 skill 第一次用，照 `mycut queue` / `add-style` 印出来的步骤做：只读不运行，写成 `MYCUT.md`，做不到的讲出来；导出带 `--style`。

## 复杂的动画

3D、抠像、特别的转场，MY CUT 不做。用 HyperFrames 或其他工具渲染成**一个场景一个档**的透明影片（ProRes 4444 `.mov` 或 VP9 `.webm`），再 `mycut import` 放上轨道。字幕和音乐仍然留在 MY CUT 里，不要画进去。轨道的名字决定它在时间轴上的颜色，也决定「重播剪辑」把它算进哪一步：写「特效」「动效」「3D」「抠像」「悬浮」是特效，「转场」是转场，「大字」「标题」是文字，其他画面轨道都当成 B-roll。素材的档名要看得懂（「烧焦转场.mov」，不是「final2.mov」），它会写在片段上。

## 出错时

- 「项目已经在别处改过了」：对方同时存了。重新 `mycut show`，照新的样子再做一次。
- 「没有存：…」：它列出的就是要修的地方。
- 改坏了：App 里按 ⌘Z（每条时间线各自撤销）；窗口没开的话，旧版本在 `<项目>/.cut/history/`，用 `mycut write <项目> <旧档> --base <etag>` 放回去。
