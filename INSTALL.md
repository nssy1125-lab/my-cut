# 一步一步安装 MY CUT

没写过程式也可以照做。全部是复制、贴上、按 Enter。第一次大约 15 到 30 分钟，多数时间在等下载。

## 开始之前

- 一台 Apple 芯片的 Mac（M1 或更新）。看法：左上角苹果图标 → 关于本机 → 芯片。Intel 的没有测过，Windows 不行。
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

更多用法在 [README](README.md)。

## 让 Claude 帮你剪（可以不装）

需要 [Claude Code](https://claude.com/claude-code) 和它的付费方案。MY CUT 本身不用钱，也不用账号。

1. 打开一个**新的**终端机窗口，检查命令装好了：

   ```bash
   mycut
   ```

   会列出一串用法。如果是 `command not found`，运行这一行，再开一个新窗口：

   ```bash
   echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zprofile
   ```

2. 在 `~/my-cut` 文件夹打开 Claude Code，说：

   > 先读 EDITOR_GUIDE.md，然后用 mycut 命令帮我剪「我的片」这个项目：剪掉讲错的和停顿，上字幕。

3. 让 MY CUT 开着，你会看到时间轴一步步改变。不喜欢就按 ⌘Z。

3D、抠像、动态图解这类画面不是 MY CUT 做的。要用别的工具（例如 HyperFrames）先做成透明影片，再拖进来放在「特效」轨道。

## 更新

先按 ⌘Q 关掉 MY CUT，再运行：

```bash
cd ~/my-cut && git pull && ./install.sh
```

你的项目和设定不会动。

## 卡住的时候

| 看到什么 | 怎么办 |
| --- | --- |
| `command not found: brew` | 第 2 步最后的 `Next steps` 没有做。做完后开一个新的终端机窗口 |
| `xcode-select` 跳出窗口要你安装 | 按安装，等它装完，再贴一次刚才那段 |
| `MY CUT 正开着` | 按 ⌘Q 关掉 App（按红色叉叉不算），再运行一次 |
| `Node 太旧了` | `brew upgrade node` |
| 下载到一半断掉 | 再运行一次同样的那一行，没问题 |
| 影片导不进去 | `brew install ffmpeg`，再重开 App |
| 听写没有反应 | 第一次在下载 3 GB 的模型，要等。出现错误就 `brew install uv`，再重开 App |
| 提示找不到素材 | 原片被搬走或改名了。MY CUT 只记位置，不会复制你的片 |

还是不行：把终端机最后二十行贴给 Claude 或 ChatGPT，问它「我在装这个，卡在这里」。

## 移除

把「应用程序」里的 MY CUT 丢进垃圾桶，再删掉 `~/my-cut` 和 `~/.mycut`（设定）。你的项目文件夹要不要留自己决定。
