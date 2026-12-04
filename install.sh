#!/bin/bash
# Build MY CUT on this Mac and put it into Applications. Run again to update.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(uname)" = Darwin ] || { echo "这是 Mac 用的。Windows 请点两下 install.cmd。"; exit 1; }
command -v node >/dev/null || { echo "还没有 Node。先运行：brew install node ffmpeg uv"; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { echo "Node 太旧了（$(node -v)），要 22 或更新。运行：brew upgrade node"; exit 1; }
if pgrep -f "/Applications/MY CUT.app/Contents/MacOS/MY CUT" >/dev/null; then
  echo "MY CUT 正开着。请先按 ⌘Q 关掉，再运行一次。"; exit 1
fi
echo "1/3 下载要用的零件（第一次要几分钟）"
[ -x node_modules/.bin/electron-builder ] && [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci
echo "2/3 建 App"
npm run build
npx electron-builder --mac dir
SRC="$(ls -d release/mac*/"MY CUT.app" | head -1)"
echo "3/3 放进「应用程序」"
rm -rf "/Applications/MY CUT.app"
ditto "$SRC" "/Applications/MY CUT.app"
mkdir -p "$HOME/.local/bin"
install -m 755 bin/mycut "$HOME/.local/bin/mycut"
echo
command -v ffmpeg >/dev/null || echo "还差 ffmpeg，没有它不能导入影片：brew install ffmpeg"
command -v uvx >/dev/null || echo "还差 uv，没有它不能自动听写：brew install uv"
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) echo "要在终端机用 mycut 命令（叫 Claude 帮你剪也要），运行这一行，再开一个新的终端机窗口："
     echo "  echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zprofile" ;;
esac
echo "装好了。到「应用程序」打开 MY CUT。"
