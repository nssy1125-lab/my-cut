# 给 AI 助手（Claude、Codex 和其他）

这个文件夹是 MY CUT，一个在 Mac 上跑的剪辑 App。打开这里的人多半**不会写程式，是要你帮忙剪片**。用他的语言回答，讲结果，不要讲程式。

## 他要你剪片

1. 先读 [EDITOR_GUIDE.md](EDITOR_GUIDE.md)。
2. 用 `mycut` 命令改项目。找不到这个命令就用这里的 `./bin/mycut`。再找不到，就是 App 还没装，照 [INSTALL.md](INSTALL.md) 带他装。
3. 项目在哪里、叫什么：`mycut list`。他只给了一支影片，就用 `mycut new` 开一个新项目。
4. 他说「帮我剪」但没说怎么剪，就做这几样，照这个顺序：听写、校对错字、剪掉讲错重来的、去停顿、上字幕。B-roll、音乐、大字等他说了再加，用他自己的素材。
   他说「用风格 2」：再读 [styles/style-2/README.md](styles/style-2/README.md)，照里面做。
5. 剪完用 `mycut snapshot` 看几张图，再跑 `mycut check`。告诉他从几秒剪到几秒、剪掉了哪几句、改了哪些错字、哪里你不确定，请他在 App 里看。
6. 他说好了才 `mycut export`。

**人名、品牌、产品名、留言关键字听不清楚时，列出来问他，不要猜着改。** 卡片和大字只写他讲过的，不要自己编数字和功能。

不要动原片，不要删他的项目，不要把影片或逐字稿传到任何地方。

## 他要你改 App 本身

只有他说要改 App 的功能或界面时才动 `src/`。`npm ci`、`npm test`、`npm run build`。`src/shared/model.ts` 是项目格式和所有剪辑动作。改完要他按 ⌘Q 关掉 App，再跑 `./install.sh` 才会看到。
