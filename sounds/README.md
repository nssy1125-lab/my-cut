# 内建的音乐和音效

打开 MY CUT 的「音频」就看得到，按播放键试听，按加号放进片里。

## 音乐

前面六首是 HoliznaCC0 做的，用 CC0 1.0 放出来：可以商用，可以改，不用写名字。档名后面是速度。声音调到差不多大，档案压小了，别的没有改。

| 歌 | 哪里来 |
|---|---|
| Make Money、Make Funk、Eat | https://opengameart.org/content/funk-collection |
| Final Level | https://opengameart.org/content/gamer-beats-collection |
| Autumn | https://opengameart.org/content/chill-beats-collection |
| Bouncing | https://opengameart.org/content/happy-pop-electronic-collection |

CC0 1.0：https://creativecommons.org/publicdomain/zero/1.0/deed.zh

Street Groove、Street Scratch：自己做的，用开源的 ACE-Step 1.5（MIT 授权）。可以商用，不用写名字。

发到 IG 或 FB 以后，平台还是有机会认错歌。真的被静音，就在那边申诉，附上上面的链接。

## 音效

四十二个，全部用程式从零做出来，没有用到别人的录音。你可以放进自己的片，做生意也可以，不用写名字。

| 什么时候 | 用哪几个 |
|---|---|
| 字、图标、小东西出来 | pop 弹出、pop 泡泡、tap 轻点、ui 弹窗 |
| 画面上有点击、打字 | click 滑鼠点击、click 按钮、key 按键 一下（一个字一下）、typing 键盘打字、typewriter 打字机 |
| 完成、提醒、答对 | ding 提示、plug 插上充电、opening 开场叮 |
| 换照片、换截图、快剪 | shutter 快门 1 到 4、快门 大声、shutter 连拍（3 种）、focus 对焦、flash 闪光灯 |
| 画面移动、放大、换场 | swoosh 转场 1 到 4、zoom 推近、slash 刀划、gear 齿轮 |
| 重点来之前，慢慢拉高 | riser 金属拉升（第 2 秒最大声）、punch 急停拉升（第 0.8 秒最大声，然后突然停）、reverse 倒吸、charge 蓄力闪烁、charge 武器充能、boost 突然加速 |
| 重点落下 | sub 低音一拳、boom 重击 短、boom 电影重击、opener 电影感开场 |
| 气氛 | slowmo 慢动作、ghost 阴森、flicker 电流闪烁 |

不用自己配：`mycut sound <项目>` 会照画面全部放好，每个风格怎么配写在 [auto/recipes.mjs](auto/recipes.mjs)，想改就改那里。

想自己加，同一个位置可以叠两三个：一个低的（sub、boom）、一个中间的（swoosh、gear）、一个高的（shutter、click）。拉升放在前面，重击放在换画面那一格。
