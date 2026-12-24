// How to connect Claude or Codex to MY CUT, on this computer: the same words for
// `mycut mcp --how` and for the settings window, so the paths are never typed by hand.

import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WIN } from './os'

export interface Way {
  id: string
  name: string
  /** where the text goes, in one line */
  where: string
  text: string
}

/** what another program runs to start the MCP server */
export function mcpCommand(o: { win: boolean; electron: boolean; exec: string; cli: string; shim?: string }): string[] {
  // the installed command keeps working after the app is updated or moved
  if (!o.win && o.shim) return [o.shim, 'mcp']
  if (!o.electron) return [o.exec, o.cli, 'mcp']
  // the app's own program is not node: Windows has node (install.cmd puts it there), a Mac can ask the app to be it
  return o.win ? ['node', o.cli, 'mcp'] : ['/usr/bin/env', 'ELECTRON_RUN_AS_NODE=1', o.exec, o.cli, 'mcp']
}

export function ways([cmd, ...args]: string[]): Way[] {
  const line = [cmd, ...args].map((x) => `"${x}"`).join(' ')
  const toml = (s: string) => (s.includes("'") ? JSON.stringify(s) : `'${s}'`)
  return [
    { id: 'claude', name: 'Claude Code', where: '贴进终端机，按回车：', text: `claude mcp add --scope user my-cut -- ${line}` },
    { id: 'codex', name: 'Codex', where: '贴进终端机，按回车：', text: `codex mcp add my-cut -- ${line}` },
    { id: 'desktop', name: 'Claude 桌面 App', where: '设定 → 开发者 → 编辑设定，加进 mcpServers：', text: JSON.stringify({ mcpServers: { 'my-cut': { command: cmd, args } } }, null, 2) },
    { id: 'toml', name: 'Codex 桌面 App', where: '没有 codex 指令时，把这几行加进 ~/.codex/config.toml 最下面：', text: `[mcp_servers.my-cut]\ncommand = ${toml(cmd)}\nargs = [${args.map(toml).join(', ')}]` },
  ]
}

export function connectWays(): Way[] {
  const shim = path.join(os.homedir(), '.local', 'bin', 'mycut')
  // every bundle that holds this (app, command line, dev server) sits next to cli.mjs
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cli.mjs')
  return ways(mcpCommand({ win: WIN, electron: !!process.versions.electron, exec: process.execPath, cli, shim: existsSync(shim) ? shim : undefined }))
}
