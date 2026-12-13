import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseConfig } from './lib/mcp-translator'

const bin = fileURLToPath(new URL('../bin/mcpatlas.js', import.meta.url))
const literal = 'synthetic-test-value'
let directory: string

beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'mcpatlas-cli-')) })
afterEach(() => { rmSync(directory, { force: true, recursive: true }) })

function config(path: string, text: string) {
  const file = join(directory, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  return file
}

function run(...args: string[]) {
  return spawnSync(process.execPath, [bin, ...args], { cwd: directory, encoding: 'utf8' })
}

describe('check', () => {
  it('finds project configurations, reports positions, and exits 1 without echoing the credential', () => {
    config('.cursor/mcp.json', `{
  "mcpServers": {
    "worker": { "command": "node", "env": { "API_TOKEN": "${literal}" } }
  }
}`)
    config('nested/.codex/config.toml', '[mcp_servers.server]\ncommand = "node"\n')
    config('node_modules/vendor/mcp.json', 'invalid')
    const result = run('check', '--json')
    expect(result.status).toBe(1)
    expect(result.stderr).toBe('')
    expect(result.stdout).not.toContain(literal)
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false, scanned: 2, critical: 1, warnings: 0,
      files: [
        { path: '.cursor/mcp.json', score: 85, findings: [{ code: 'secret', line: 3 }] },
        { path: 'nested/.codex/config.toml', score: 100, findings: [] },
      ],
    })
  })

  it('rewrites supported secrets in place using environment references and rechecks the saved file', () => {
    const file = config('.vscode/mcp.json', JSON.stringify({ servers: { worker: {
      type: 'stdio', command: 'node', env: { API_TOKEN: literal },
    } } }))
    const result = run('check', '--fix', '--json', '--', file)
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, files: [{ fixed: 1, score: 100 }] })
    const data = JSON.parse(readFileSync(file, 'utf8'))
    expect(data.servers.worker.env.API_TOKEN).toBe('${env:API_TOKEN}')
    expect(data.inputs).toBeUndefined()
    expect(run('check', file, '--fix').stdout).toContain('100/100')
  })

  it('keeps schema errors critical and preserves an invalid file', () => {
    const file = config('mcp.json', '{"mcpServers": {"worker": {"env": {"API_TOKEN": "synthetic"}}}}')
    const before = readFileSync(file, 'utf8')
    const result = run('check', file, '--fix', '--json')
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).files[0].findings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'command' })]))
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('blocks duplicate JSON keys that could hide a credential from normalization', () => {
    const file = config('mcp.json', '{"mcpServers":{"worker":{"command":"node","env":{"API_TOKEN":"synthetic-value"},"env":{}}}}')
    const result = run('check', file, '--json')
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).files[0].findings[0]).toMatchObject({ code: 'syntax', line: 1 })
  })

  it('supports warning-only gates and separates usage errors', () => {
    const file = config('mcp.json', '{"mcpServers":{"remote":{"url":"http://example.test/mcp"}}}')
    expect(run('check', file).status).toBe(0)
    expect(run('check', file, '--fail-on-warning').status).toBe(1)
    expect(run('check', 'missing.json').status).toBe(2)
  })

  it('audits Continue YAML with real line numbers', () => {
    config('.continue/mcpServers/worker.yaml', 'name: Team\nversion: 1.0.0\nschema: v1\nmcpServers:\n  - name: worker\n    command: node\n    env:\n      API_TOKEN: synthetic-fixture\n')
    const result = run('check', '--json')
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).files[0]).toMatchObject({ client: 'continue', findings: [{ code: 'secret', line: 8 }] })
  })
})

describe('convert', () => {
  it('converts Zed JSONC to Codex TOML without mixing notes into stdout', () => {
    const input = config('.zed/settings.json', '{ // comment\n "context_servers": { "worker": { "command": "node", }, }, }')
    const result = run('convert', input, '--to', 'codex')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('[mcp_servers.worker]')
    expect(result.stderr).toContain('Root key renamed')
    expect(parseConfig(result.stdout).issues).toEqual([])
  })

  it('writes a Continue YAML block and protects an existing destination', () => {
    const input = config('mcp.json', '{"mcpServers":{"worker":{"command":"node","env":{"TOKEN":"${env:WORKER_TOKEN}"}}}}')
    const output = join(directory, 'worker.yml')
    const result = run('convert', input, '--to', 'continue', '--out', output)
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('')
    const contents = readFileSync(output, 'utf8')
    expect(contents).toContain('${{ secrets.WORKER_TOKEN }}')
    expect(parseConfig(contents).servers[0]).toMatchObject({ name: 'worker', transport: 'stdio' })
    expect(run('convert', input, '--to', 'continue', '--out', output).status).toBe(2)
    expect(readFileSync(output, 'utf8')).toBe(contents)
  })
})
