# 一步一步安装 MY CUT

没写过程式也可以照做。第一次大约 15 到 30 分钟，多数时间在等下载。

## 最省事：叫 AI 帮你装

已经在用 Claude Code 或 Codex 的话，新开一个对话，贴上这句就好，Mac 和 Windows 都一样：

> 帮我把 https://github.com/nssy1125-lab/my-cut 下载到我的用户文件夹，读里面的 INSTALL.md，帮我装好，再告诉我怎么打开。

它会问你可不可以执行几个命令，看过再允许。要输入密码的时候它会停下来给你自己输入。

**已经装过，要更新：** 打开 MY CUT，首页有「有新版」就按 **更新**，不用做别的。接了 MCP 的，跟 Claude 或 Codex 说「更新 MY CUT」也可以。

没有看过「有新版」的，是 2026 年 12 月 25 日以前装的，要先这样更新一次，以后就会自己提醒。先关掉 MY CUT（Mac 按 ⌘Q），再新开一个对话，贴上这句：

> 帮我更新 MY CUT：到我用户文件夹里的 my-cut，git pull，再按 INSTALL.md 的「更新」那段重新安装。

更新好后，把 Claude 或 Codex 关掉再打开一次，它才会用到新版。你的项目和设定不会动。自己更新：[Mac](#更新mac) 或 [Windows](#更新windows)。

**装好之后，接进对话（建议）：** 再贴这一句。以后在任何对话讲「帮我剪这条片」就可以，不用打开 MY CUT。

> 帮我把 MY CUT 的 MCP 接上：到我用户文件夹里的 my-cut，照 AGENTS.md 做。

想自己来：[Mac](#mac) 或 [Windows](#windows)。

# Mac

## 开始之前

- 一台 Apple 芯片的 Mac（M1 或更新）。看法：左上角苹果图标 → 关于本机 → 芯片。Intel 的没有测过。
- 5 GB 以上的空间。
- Mac 的开机密码，装 Homebrew 时会问。

为什么不能直接下载一个 App？因为它没有付费的 Apple 开发者签名，macOS 会挡别人传来的。在自己的电脑上建就没有这个问题。

## 1. 打开终端机

按 ⌘ + 空格，输入 `terminal`，按 Enter。会出现一个可以打字的窗口，下面每一段都贴到这里，再按 Enter。

**一次贴一段，等它跑完再贴下一段。** 跑完的样子：最下面又出现你的用户名和一个 `%`。

## 2. 装 Homebrew

Homebrew 是帮你装其他工具的工具。先看有没有：

```bash
brew --version
```

出现版本号就跳到第 3 步。出现 `command not found`，就到 [brew.sh](https://brew.sh) 复制首页那一行，贴上。

- 它会问密码。**打密码时画面不会显示任何字，这是正常的**，打完按 Enter。
- 最后它会写 `Next steps`，下面有两三行以 `echo` 和 `eval` 开头的命令。**把那几行也复制贴上**，不然下一步会说找不到 `brew`。

## 3. 装三个工具

```bash
brew install node ffmpeg uv
```

| 工具 | 做什么 |
| --- | --- |
| node | 把原始码建成 App |
| ffmpeg | 读影片、输出成片 |
| uv | 自动听写 |

## 4. 下载 MY CUT

```bash
git clone https://github.com/nssy1125-lab/my-cut.git ~/my-cut
```

它会放在你的用户文件夹里，叫 `my-cut`。不要删，以后更新要用。

## 5. 安装

```bash
cd ~/my-cut && ./install.sh
```

看到「装好了。到「应用程序」打开 MY CUT。」就完成了。如果它上面还写了「还差……」或要你再运行一行，照做就好。

## 6. 第一次打开

1. 到「应用程序」打开 **MY CUT**。
2. 选一个放项目的文件夹，例如在「影片」里新建一个 `MY CUT`。
3. 按 **新项目**，取名字，把一支你讲话的片拖进去。
4. 左边 **文字稿** → **听写**。第一次会下载约 3 GB 的语音模型，之后不用再下载，也不用联网。
5. 按 **去停顿**，再按 **用文字稿生成字幕**。
6. 右上角 **导出**。成片在项目文件夹的 `out` 里。

更多用法看 [怎么用](USING.md)。

## 更新（Mac）

首页出现「有新版」就按 **更新**，建好再按 **重新打开**，中间可以继续剪。自己来的话，先按 ⌘Q 关掉 MY CUT，再运行：

```bash
cd ~/my-cut && git pull && ./install.sh
```

你的项目和设定不会动。

# Windows

Windows 10 或 11，64 位元，5 GB 以上的空间。不用独立显卡。

## 1. 打开 PowerShell

按键盘上的 Windows 键，输入 `powershell`，按 Enter。下面每一段贴到这里，再按 Enter。**一次贴一段，等它跑完再贴下一段。**

## 2. 装 Git

```powershell
winget install --id Git.Git --exact --source winget
```

装完**关掉这个窗口，再打开一次 PowerShell**，不然它找不到 git。

说找不到 `winget`：到 Microsoft Store 更新「应用安装程序」（App Installer），再来一次。

## 3. 下载 MY CUT

```powershell
git clone https://github.com/nssy1125-lab/my-cut.git "$HOME\my-cut"
```

## 4. 安装

```powershell
& "$HOME\my-cut\install.cmd"
```

它会自己装 Node、ffmpeg、uv，建好 App，在桌面放一个 **MY CUT**。中间 Windows 可能问要不要允许安装，按是。看到「装好了。点两下桌面上的 MY CUT。」就完成了。

也可以到文件夹里点两下 `install.cmd`，一样的。

之后的用法和 Mac 一样，从上面的「第一次打开」第 2 步开始看。快捷键里的 `⌘` 在 Windows 是 `Ctrl`。

## 更新（Windows）

首页出现「有新版」就按 **更新**。MY CUT 会关掉，开一个窗口跑几分钟，做好自己再打开。自己来的话，先关掉 MY CUT，再运行：

```powershell
cd "$HOME\my-cut"; git pull; .\install.cmd
```

## 跟 Mac 不一样的地方

- 听写的模型约 1.6 GB，用处理器跑，比 Mac 慢，一分钟的片要一两分钟或更久。
- 导入 iPhone 的 HDR 影片也比较慢。转档的时候已经可以开始剪。
- 在 GitHub 的 Windows 机器上从安装到导出整套测过，还没有在各种牌子的电脑上试。遇到问题把画面上的字贴给 Claude 或 Codex。

# 装好之后

## 让 Claude 或 Codex 帮你剪

用你自己的账号，打开 `my-cut` 这个文件夹就可以，不用 API key。步骤和可以照抄的说法在 [怎么用](USING.md#叫-ai-剪)。

## 卡住的时候

| 看到什么 | 怎么办 |
| --- | --- |
| `command not found: brew` | 第 2 步最后的 `Next steps` 没有做。做完后开一个新的终端机窗口 |
| `xcode-select` 跳出窗口要你安装 | 按安装，等它装完，再贴一次刚才那段 |
| `MY CUT 正开着` | 按 ⌘Q 关掉 App（按红色叉叉不算），再运行一次 |
| `MY CUT 还在做事` | 等导出或听写做完，再运行一次 |
| `Node 太旧了` | `brew upgrade node` |
| 下载到一半断掉 | 再运行一次同样的那一行，没问题 |
| 影片导不进去 | `brew install ffmpeg`，再重开 App |
| 听写没有反应 | 第一次在下载 3 GB 的模型，要等。出现错误就 `brew install uv`，再重开 App |
| 提示找不到素材 | 原片被搬走或改名了。MY CUT 只记位置，不会复制你的片 |

还是不行：把终端机最后二十行贴给 Claude 或 ChatGPT，问它「我在装这个，卡在这里」。

## 移除

Mac：把「应用程序」里的 MY CUT 丢进垃圾桶，再删掉 `~/my-cut` 和 `~/.mycut`（设定）。Windows：删掉桌面和开始菜单的捷径，再删掉用户文件夹里的 `my-cut` 和 `.mycut`。你的项目文件夹要不要留自己决定。
