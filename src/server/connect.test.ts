import { describe, expect, it } from 'vitest'
import { mcpCommand, ways } from './connect'

const o = { exec: '/a/MY CUT', cli: '/a/dist/cli.mjs' }

describe('how to connect the AI', () => {
  it('uses the installed command on a Mac', () => {
    expect(mcpCommand({ ...o, win: false, electron: true, shim: '/h/.local/bin/mycut' })).toEqual(['/h/.local/bin/mycut', 'mcp'])
  })
  it('never starts the app window in place of node', () => {
    expect(mcpCommand({ ...o, win: false, electron: true })).toEqual(['/usr/bin/env', 'ELECTRON_RUN_AS_NODE=1', '/a/MY CUT', '/a/dist/cli.mjs', 'mcp'])
    expect(mcpCommand({ ...o, win: true, electron: true, shim: 'ignored' })).toEqual(['node', '/a/dist/cli.mjs', 'mcp'])
    expect(mcpCommand({ ...o, exec: '/bin/node', win: false, electron: false })).toEqual(['/bin/node', '/a/dist/cli.mjs', 'mcp'])
  })
  it('keeps a path with spaces in one piece in every form', () => {
    const [claude, codex, desktop, toml] = ways(['/a b/mycut', 'mcp'])
    expect(claude.text).toBe('claude mcp add --scope user my-cut -- "/a b/mycut" "mcp"')
    expect(codex.text).toContain('-- "/a b/mycut" "mcp"')
    expect(JSON.parse(desktop.text).mcpServers['my-cut']).toEqual({ command: '/a b/mycut', args: ['mcp'] })
    expect(toml.text).toContain("command = '/a b/mycut'")
  })
})
