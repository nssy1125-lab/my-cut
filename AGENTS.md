# 给 AI 助手（Claude、Codex 和其他）

这个文件夹是 MY CUT，一个在 Mac 和 Windows 上跑的剪辑 App。打开这里的人多半**不会写程式，是要你帮忙剪片**。用他的语言回答，讲结果，不要讲程式。

## 他要你剪片

有 `my-cut` 的 MCP 工具（`start`、`cut`、`captions`……）就用那个，照它自己的说明做，下面的命令不用看。没有才用下面的。

1. 先读 [EDITOR_GUIDE.md](EDITOR_GUIDE.md)。
2. 用 `mycut` 命令改项目。找不到这个命令，就在这个文件夹用 `node dist/cli.mjs`，后面写的一样。`dist` 也没有，就是还没装，先帮他装（看下面）。
3. 项目在哪里、叫什么：`mycut list`。他只给了一支影片，就用 `mycut new` 开一个新项目。
4. 他说「帮我剪」但没说怎么剪，就做这几样，照这个顺序：听写、校对错字、剪掉讲错重来的、去停顿、上字幕。B-roll、大字等他说了再加，用他自己的素材。画面都放好，最后跑 `mycut sound <项目>`：音效和音乐会照画面自己放好，他自己的先用，没有就用 `sounds/` 里内建的。改了画面就再跑一次。用别的风格的 `make.mjs` 剪的，它自己会放，不用再跑。
   他说「用风格 2」：再读 [styles/style-2/README.md](styles/style-2/README.md)，照里面做。风格 1、3、8、9 也已经在里面，分别读 `styles/` 里的 `clean-talk`、`red-glass`、`editorial-grid`、`lifestyle` 的 README.md。
5. 剪完用 `mycut snapshot` 看几张图，再跑 `mycut check`。告诉他从几秒剪到几秒、剪掉了哪几句、改了哪些错字、哪里你不确定，请他在 App 里看。
6. 他说好了才 `mycut export`。

**人名、品牌、产品名、留言关键字听不清楚时，列出来问他，不要猜着改。** 卡片和大字只写他讲过的，不要自己编数字和功能。

不要动原片，不要删他的项目，不要把影片或逐字稿传到任何地方。

## 等着的片

他给你下载的风格包或别人的剪辑 skill（zip、文件夹）：`mycut add-style <路径…>`，不要自己解压复制。说装过不一样的版本，问过他才加 `--replace`。`mycut styles` 看装了哪些。

他说「剪 MY CUT 里等着的片」：他在 App 首页拖了影片、选了风格，在等你剪。跑 `mycut queue`（MCP 工具叫 `waiting`），它会列出哪个项目、哪个风格、做法在哪个档案。照它说的一条一条剪到导出，不用再问他要影片或风格。项目已经开好、材料已经放进去，不要开新项目（`mycut queue` 会讲这一条是讲话片、录音还是一批片段）。

## 他还没装

Mac 跑 `./install.sh`，Windows 跑 `cmd /c install.cmd`。前面要有什么、卡住怎么办在 [INSTALL.md](INSTALL.md)。要密码、要他按允许的地方，停下来给他自己做。装完告诉他 App 在哪里打开（Mac 在「应用程序」，Windows 在桌面）。第一次打开要选放项目的文件夹；他想直接在这里开始，就问他放哪里，用 `mycut config --root <文件夹>`。

## 他要更新

请他先关掉 MY CUT 的窗口（Mac 按 ⌘Q），再用 MCP 的 `update`，或跑 `mycut update`。没有这个指令就是旧版：在这个文件夹 `git pull`，再装一次。它说文件夹里有改过的档案，先看 `git status`，问过他才处理，不要直接丢掉。更新完请他把 AI 关掉再开。

## 他要接 MCP（在任何对话都可以叫你剪）

接了之后，他在哪个文件夹、Claude 桌面 App 或 Codex，讲一句「帮我剪这条片」就可以，不用打开 MY CUT。

1. 跑 `mycut mcp --how`，它会印出 Claude Code、Codex、Claude 桌面 App 各自要加的东西，路径已经填好。
2. 先告诉他你会改哪一个设定，他同意了才加。只加 `my-cut` 这一个，别的设定不要动。
3. 请他把 AI 关掉再开，说「看一下我的剪辑项目」。看得到就好了。

## 他要在你这里看到剪辑界面

界面就是一个网页，可以放在对话旁边，不用开 App：

- **Claude 桌面版**：用内建浏览器的 `preview_start`，名字是 `my-cut`（写在 `.claude/launch.json`），它会在 `http://127.0.0.1:4748` 打开。
- **Codex 或其他**：在背景跑 `node dist/dev.mjs 4748`，再用你的浏览器打开 `http://127.0.0.1:4748`。没有浏览器就把网址给他。
- 直接打开一个项目：网址后面加 `#/p/<项目名字>`。

你用 `mycut` 改的，那里马上看得到。大的影片用 `mycut import <项目> <路径>` 加进去，不要叫他拖进网页：拖进去会多复制一份。这个界面只给他自己的电脑看，不要开给别人连。

## 他要你改 App 本身

只有他说要改 App 的功能或界面时才动 `src/`。`npm ci`、`npm test`、`npm run build`。`src/shared/model.ts` 是项目格式和所有剪辑动作。改完要他关掉 App（Mac 按 ⌘Q），再跑一次安装才会看到。
