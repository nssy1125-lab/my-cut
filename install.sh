#!/bin/bash
# Build MY CUT on this Mac and put it into Applications. Run again to update.
# The app updates itself in two halves: --build while it is open, then --swap <its pid>,
# which waits until it has closed, puts the new one there and opens it.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(uname)" = Darwin ] || { echo "这是 Mac 用的。Windows 请点两下 install.cmd。"; exit 1; }
command -v node >/dev/null || { echo "还没有 Node。先运行：brew install node ffmpeg uv"; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { echo "Node 太旧了（$(node -v)），要 22 或更新。运行：brew upgrade node"; exit 1; }
APP="/Applications/MY CUT.app"
HALF="${1:-}"
# an open window or a running export stops the update; the MCP that waits inside Claude or Codex does not
busy() { pgrep -fl "^$APP/Contents/MacOS/MY CUT" | grep -vE 'cli\.mjs (mcp|update)$' || true; }
stop_if_busy() {
  local now; now="$(busy)"
  [ -n "$now" ] || return 0
  case "$now" in
    *cli.mjs*) echo "MY CUT 还在做事（例如导出）。等它做完，再运行一次。" ;;
    *) echo "MY CUT 正开着。请先按 ⌘Q 关掉，再运行一次。" ;;
  esac
  exit 1
}
if [ "$HALF" = --swap ]; then
  LOGS="${MYCUT_HOME:-$HOME/.mycut}"; mkdir -p "$LOGS"
  exec >"$LOGS/update.log" 2>&1
  # whatever happens there is an app to come back to
  trap 'open ${MYCUT_HOME:+--env "MYCUT_HOME=$MYCUT_HOME"} "$APP"' EXIT
  for _ in $(seq 120); do kill -0 "$2" 2>/dev/null || break; sleep 0.5; done
fi
[ "$HALF" = --build ] || stop_if_busy
if [ "$HALF" != --swap ]; then
echo "1/3 下载要用的零件（第一次要几分钟）"
[ -x node_modules/.bin/electron-builder ] && [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci
echo "2/3 建 App"
npm run build
npx electron-builder --mac dir
fi
[ "$HALF" != --build ] || exit 0
SRC="$(ls -d release/mac*/"MY CUT.app" | head -1)"
echo "3/3 放进「应用程序」"
# copy first, then swap, so there is always a whole app in place
NEW="/Applications/.MY CUT new.app"; OLD="/Applications/.MY CUT old.app"
rm -rf "$NEW" "$OLD"
ditto "$SRC" "$NEW"
stop_if_busy
[ ! -e "$APP" ] || mv "$APP" "$OLD"
mv "$NEW" "$APP"
rm -rf "$OLD"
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
echo "Claude 或 Codex 接了 MY CUT 的话，把它关掉再打开一次，才会用到新版。"
