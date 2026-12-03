#!/bin/bash
# Build MY CUT on this Mac and put it into Applications. Run again to update.
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "要先装 Node：https://nodejs.org （或 brew install node）"; exit 1; }
[ -x node_modules/.bin/electron-builder ] || npm ci
npm run build
npx electron-builder --mac dir
SRC="$(ls -d release/mac*/"MY CUT.app" | head -1)"
if pgrep -f "/Applications/MY CUT.app/Contents/MacOS/MY CUT" >/dev/null; then
  echo "MY CUT 正开着。请先存好、按 ⌘Q 关掉，再运行一次。"; exit 1
fi
rm -rf "/Applications/MY CUT.app"
ditto "$SRC" "/Applications/MY CUT.app"
mkdir -p "$HOME/.local/bin"
install -m 755 bin/mycut "$HOME/.local/bin/mycut"
command -v ffmpeg >/dev/null || echo "还差 ffmpeg：brew install ffmpeg"
command -v uvx >/dev/null || echo "要自动听写的话，再装 uv：brew install uv"
echo "装好了。到「应用程序」打开 MY CUT。"
