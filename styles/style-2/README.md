# 风格 2：黑底杂志UI

教学类直式短片用的整套风格。讲到步骤就切到黑底的动效卡片，讲到重点回到人；字幕是小小一块黑底，讲到哪个字哪个字才亮。

不用另外装东西，MY CUT 自己会做。只给 9:16 的片用。

> 用风格 2 剪「我的片」。

跟 Claude 或 Codex 说这一句就行。下面是写给它看的。

---

## 给 AI：怎么做

1. 先照 [EDITOR_GUIDE.md](../../EDITOR_GUIDE.md) 剪好：听写、校对、剪掉讲错的、去停顿。**卡片要对着讲话的时间，所以剪完才做。**
2. `mycut look <项目> style-2` 换整套文字样式，再 `mycut captions <项目>`（一行最多 8 个中文字，太长会照意思断成两条）。
3. `mycut words <项目> --json` 有每个字在成片第几秒（`ts` 到 `te`），不加 `--json` 比较好读。想好哪几句配哪张卡片（下面有规则），写成一个 `cards.json`，放在项目文件夹里。
4. `mycut cards <项目> <项目文件夹>/cards.json`。每秒画面大约要做 1–3 秒。
5. `mycut snapshot <项目> <每张卡片的中间和结尾> --safe`，一张一张看：字对不对、有没有盖住字幕或脸、出现的时候他是不是正在讲这个。
6. 要改：只把要改的那几张写进 JSON 再跑一次，同一个 `id` 会换掉旧的。删掉一张：`mycut run` 里 `m.remove(p, ['card-编号'])`。

### 规则

- **卡片上的内容只能是他讲的，或他给你的。** 不要编数字、价钱、功能、评价、别人说过的话。`cta` 的关键字和回复也一样，他没讲就不要放 `cta`，问他。
- **出现要准**：`at` = 那个词开始讲的时间，宁可晚一点点，不要先出来。停顿后的第一个词，听写常常标早 0.3–0.6 秒（最常见就是「第一步」），用 `ffmpeg -i <素材> -af silencedetect=n=-35dB:d=0.25 -f null -` 看声音真正开始的时间。卡片里面一项一项出现的，用各自的 `at`（从这张卡片开始算的秒数）对着他念的时间。
- **一张 1–3 秒。** 讲同一件事就留着，里面一项一项加；换一件事才换卡片。
- **开头和结尾是人。** 整支片人出现的时间至少三成，讲感受、讲结论的时候一定是人。连续黑底不要超过 15 秒左右。
- **卡片和卡片要接着放**：前一张的 `at + dur` = 后一张的 `at`，中间不要闪一下人脸。后面没有卡片就回到人。
- **卡片要够时间出完**：里面最后一样东西出现后，至少再留 0.6 秒。`title` 的英文是一个字母一个字母出来的，一个字母 0.045 秒。
- **卡片做好以后才又剪短了片**：时间轴上的卡片会跟着移动，`cards.json` 不会。再跑之前，照 `mycut show` 的新时间改 `at`。
- 有「第一步、第二步」才用 `step`（一张大约 0.8–1.2 秒，就是他念「第一步」的时候）和 `tracker`。没有步骤不要硬分。
- 字幕一直在（画面中间偏下 y = 1290–1370）。卡片里要人读的字放在 y 300–1250、x 110–970 之间；y 880 以下不要超过 x 860（右边是 IG / FB 的按钮）。
- 颜色只用黑灰、奶油白、青柠绿 `#B4E600`；红色只给「不行、错」。**不要彩色渐层、霓虹、深青柠色的底。**
- 有他自己的截图、录屏、照片，先用那个，比画出来的好。图片用 `photos`。影片要放在黑底上：先放一张 `black`，再用 `mycut run` 在 `cards` 那条轨道上面加一条 `{ id: 'on-card', name: '黑底上的影片', kind: 'video', clips: [] }`，影片放那条。放在 `broll` 会被黑底盖住。
- 音效和音乐：卡片、B-roll 都放好以后跑 `mycut sound <项目>`，会照风格 2 的配法自己放。他自己的先用，没有就用内建的（`sounds/`）。改了卡片就再跑一次。不要一个一个手动加。

### `cards.json`

一个列表。每张都要有 `id`（英文，不重复）、`type`、`at`（成片第几秒）、`dur`（几秒）。

```json
[
  { "id": "hook", "type": "title", "at": 0.8, "dur": 1.6, "lines": [
    { "text": "全网都在讲" },
    { "text": "AI Editing", "font": "italic" },
    { "text": "怎么用", "color": "lime", "size": 270, "at": 0.7 } ] },
  { "id": "s1", "type": "step", "at": 5.2, "dur": 1.0, "n": 1, "total": 3, "title": "第一步", "word": "Download." },
  { "id": "apps", "type": "install", "at": 6.2, "dur": 2.4, "apps": [ { "name": "Claude", "by": "Anthropic" }, { "name": "ChatGPT", "by": "OpenAI", "at": 0.9 } ] },
  { "id": "steps", "type": "tracker", "at": 6.2, "dur": 12.0, "steps": ["下载", "打开", "开始讲"], "now": [0, 4.1, 8.3] }
]
```

| `type` | 是什么 | 要写的 | 可以写的 |
| --- | --- | --- | --- |
| `title` | 大字，一行一行升上来 | `lines`: `text` | 每行 `font`（`serif` `italic` 只给英文 `sans` `tall` 粗高英文）、`color`（`cream` `lime` `dim` `ghost`）、`size`、`at`；`top` |
| `step` | 有框的步骤卡，全屏 | `n` `total` `title` | `word`：下面一个英文单字 |
| `tracker` | 上面一排步骤，走到哪亮到哪 | `steps` `now`（每一步从第几秒开始，从这张算） | 透明，叠在别的卡片上；放 `step` 的时候先断开，断开后每段一张：第二步那段 `now: [0, 0]`，第三步那段 `now: [0, 0, 0]` |
| `connect` | A（或者 B）接上 C，中间一条线 | `from`（一个或几个名字） `to` | `via` 线上的小牌（例如 MCP）、`or`（默认「或者」）、`to_at` `via_at`；`from` 每个可写成 `{ "text": …, "at": … }` |
| `install` | App 下载到装好（他讲「下载」「安装」才用） | `apps`: `name` | `by` `image` `tag` `at`，最多 3 个 |
| `bar` | 白色输入框，一个字一个字打出来再送出 | `text` | `label`（上面小字）、`type_at` |
| `list` | 清单，一行一行打勾 | `rows`: `text` | `title` `note`；每行 `note` `at` `tick: false`；最多 5 行 |
| `number` | 大数字 | `text` | `label` `note` |
| `photos` | 一到四张图，像发牌一样摊开 | `images`：档名，从 JSON 的位置算 | 每张可写成 `{ "file": …, "at": … }`。直的图最好，会裁成 9:16 |
| `chat` | 留言串 | `rows`: `name` `text` | 每行 `at` |
| `sign` | 红色牌子掉下来 | `text` | `strong`：后面粗的字。透明 |
| `cta` | 关键字放大＋留言框打字＋爱心＋回复 | `keyword` | `name` `reply` `size` `top` `type_at` `reply_at`，`dur` 至少 3 秒。透明，叠在人上面。盖住嘴就用 `note_top` 把留言框往下移（默认 1050，两个框加起来高 220，字幕从 1290 开始） |
| `black` | 只有黑底 | | 上面可以放你自己的大字 |
| `html` | 上面都不合适时自己画 | `html` | |

每张都可以加：`bg: true / false`（要不要黑底。`false` 就是透明，叠在人上面）、`focus: false`（不要进出时的模糊）、`top`（从上面算几个像素）、`css`（只改这一张的样子，例如 `".bar p{font-size:60px}"`，class 名看 [cards.css](cards.css)）。

字太长会自动缩小。大字一行不要超过 7 个中文字。

### 自己画一张（`html`）

`html` 是 1080×1920 画面里的内容，[cards.css](cards.css) 的 class 都能用：`box`、`serif`、`italic`、`mono`、`lime`、`dim`，动作 `rise`、`pop`、`drop`、`slide`、`fade`、`cut`，加 `style="--at:0.6"` 就是 0.6 秒时出现。自己写动作只能用 **CSS animation**，不要用 JavaScript 或 transition：MY CUT 是一格一格拍的。图片写档名，从 JSON 的位置算。

```json
{ "id": "vs", "type": "html", "at": 12, "dur": 2, "html": "<div class='box rise' style='top:460px;padding:60px;text-align:center'><div class='serif' style='font-size:120px'>手动</div><div class='mono dim' style='font-size:30px'>VS</div><div class='serif lime pop' style='font-size:120px;--at:0.7'>AI</div></div>" }
```

### 大字压在人后面

这是唯一要另外装工具的效果，他要求才做。用 [HyperFrames](https://github.com/heygen-com/hyperframes)（免费，`npx hyperframes remove-background`）把那一段讲话去背成透明 `.webm`，`mycut import` 进来，放在大字上面的一条轨道，开始时间和 `in` 跟底下那段讲话对齐。先跟他说要多久、会下载什么。

## 里面有什么

| 档案 | 来源和授权 |
| --- | --- |
| `cards.css`、`art/` | 跟 MY CUT 一样是 MIT |
| `fonts/` | Noto Serif CJK SC（只留常用字）、Instrument Serif Italic、Anton、DM Mono。都是 [SIL OFL 1.1](fonts/OFL.txt)：可以商用，不能单独拿去卖 |

想换成自己的品牌色：改 `cards.css` 最上面的 `--lime`，和 `src/shared/model.ts` 里 `LOOKS` 的颜色，再跑一次 `./install.sh`。
