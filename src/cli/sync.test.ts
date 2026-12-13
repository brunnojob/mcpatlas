import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { parseConfig } from '../lib/mcp-translator'

const bin = fileURLToPath(new URL('../../bin/mcpatlas.js', import.meta.url))
const worker = { command: 'node', args: ['/app/server.js'], env: { API_TOKEN: '${API_TOKEN}' } }
let directory: string
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'mcpatlas-sync-')) })
afterEach(() => { rmSync(directory, { recursive: true, force: true }) })

function write(path: string, value: string) {
  const file = join(directory, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, value)
}
function run(...args: string[]) {
  return spawnSync(process.execPath, [bin, 'sync', ...args], {
    cwd: directory, encoding: 'utf8', timeout: 4000, env: { ...process.env, API_TOKEN: 'runtime-secret-value' },
  })
}
const read = (path: string) => readFileSync(join(directory, path), 'utf8')

it('previews without writes, merges all formats, and preserves unresolved environment references', () => {
  write('mcpatlas.json', JSON.stringify({ mcpServers: { worker } }))
  const before = '{\n  // keep this comment\n  "existing": "keep",\n  "servers": {"local": {"type":"stdio", "command":"python3"}},\n}\n'
  write('.vscode/mcp.json', before)
  write('.codex/config.toml', 'model = "example"\n')
  expect(run('--dry-run')).toMatchObject({ status: 0, stderr: '' })
  expect(existsSync(join(directory, '.cursor'))).toBe(false)
  expect(read('.vscode/mcp.json')).toBe(before)
  const result = run()
  expect(result.status, result.stderr).toBe(0)
  const vscode = read('.vscode/mcp.json')
  expect(vscode).toContain('// keep this comment')
  expect(parseConfig(vscode, 'vscode').raw).toMatchObject({
    existing: 'keep', servers: { local: { command: 'python3' }, worker: { type: 'stdio', env: { API_TOKEN: '${env:API_TOKEN}' } } },
  })
  expect(parseConfig(read('.cursor/mcp.json'), 'cursor').servers[0].env.API_TOKEN).toBe('${env:API_TOKEN}')
  expect(JSON.parse(read('claude_desktop_config.json')).mcpServers.worker.env.API_TOKEN).toBe('${API_TOKEN}')
  expect(parseConfig(read('.codex/config.toml'), 'codex').raw).toMatchObject({ model: 'example', mcp_servers: { worker: { env_vars: ['API_TOKEN'] } } })
  for (const file of ['.cursor/mcp.json', '.vscode/mcp.json', '.codex/config.toml', 'claude_desktop_config.json']) {
    expect(read(file)).not.toContain('runtime-secret-value')
  }
  expect(run().stdout.match(/unchanged/g)).toHaveLength(4)
})

it('accepts custom targets relative to --from and removes disabled names without touching other servers', () => {
  write('project/master.json', JSON.stringify({ targets: { vscode: 'ide/mcp.json' }, mcpServers: { worker: { ...worker, disabled: true } } }))
  write('project/ide/mcp.json', JSON.stringify({ servers: { worker: { command: 'node' }, keep: { command: 'node' } } }))
  const result = run('--from', 'project/master.json')
  expect(result.status, result.stderr).toBe(0)
  expect(Object.keys(JSON.parse(read('project/ide/mcp.json')).servers)).toEqual(['keep'])
  expect(existsSync(join(directory, 'project/.cursor'))).toBe(false)
})

it('refuses inline credentials and validates all destinations before writing', () => {
  write('mcpatlas.json', JSON.stringify({ mcpServers: { worker: { url: 'https://example.test/mcp?api_key=synthetic-value' } } }))
  const refused = run()
  expect(refused.status).toBe(2)
  expect(refused.stderr).toContain('inline credential')
  expect(refused.stderr).not.toContain('synthetic-value')
  expect(existsSync(join(directory, '.cursor'))).toBe(false)
  write('mcpatlas.json', JSON.stringify({ mcpServers: { worker } }))
  write('.vscode/mcp.json', '[]')
  expect(run().status).toBe(2)
  expect(existsSync(join(directory, '.cursor'))).toBe(false)
})

it.skipIf(process.platform === 'win32')('rejects symlink destinations', () => {
  write('mcpatlas.json', JSON.stringify({ mcpServers: { worker } }))
  write('nested/original.json', '{}')
  symlinkSync(join(directory, 'nested'), join(directory, '.cursor'))
  expect(run().stderr).toContain('without symbolic links')
  expect(existsSync(join(directory, 'nested/mcp.json'))).toBe(false)
})

it('can replace a detected credential in a managed destination without copying it onward', () => {
  write('mcpatlas.json', JSON.stringify({ targets: { cursor: '.cursor/mcp.json' }, mcpServers: { worker } }))
  write('.cursor/mcp.json', JSON.stringify({ mcpServers: { worker: { command: 'node', env: { API_TOKEN: 'synthetic-old-value' } } } }))
  const result = run()
  expect(result.status, result.stderr).toBe(0)
  expect(read('.cursor/mcp.json')).not.toContain('synthetic-old-value')
})
