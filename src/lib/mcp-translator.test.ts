import { describe, expect, it } from 'vitest'
import { clients, parseConfig, translate, updateServer, type Client } from './mcp-translator'

const claude = `{
  // Shared MCP JSON
  "mcpServers": {
    "worker": {
      "command": "node",
      "args": ["/tools/server.js",],
      "env": { "WORKER_KEY": "${'${WORKER_KEY}'}" },
    },
  },
}`
const normalized = parseConfig(claude, 'claude')

describe('translator', () => {
  it('parses comments and trailing commas without stripping string content', () => {
    expect(normalized.issues).toEqual([])
    expect(normalized.servers[0]).toMatchObject({ transport: 'stdio', command: 'node', args: ['/tools/server.js'], env: { WORKER_KEY: '${WORKER_KEY}' } })
    expect(parseConfig('{"mcpServers":{"docs":{"url":"https://example.test/mcp"}}}').servers[0].url).toBe('https://example.test/mcp')
  })

  it.each(Object.keys(clients) as Client[])('round-trips stdio through %s', client => {
    const converted = translate(normalized, client)
    const result = parseConfig(converted.output, client)
    expect(result.issues).toEqual([])
    expect(result.servers).toHaveLength(1)
    expect(result.servers[0]).toMatchObject({ transport: 'stdio', command: 'node', args: ['/tools/server.js'] })
    const roundTrip = translate(result, 'claude')
    expect(parseConfig(roundTrip.output, 'claude').servers[0].env).toEqual({ WORKER_KEY: '${WORKER_KEY}' })
  })

  it('creates a masked input for VS Code and preserves an existing declaration', () => {
    const converted = JSON.parse(translate(normalized, 'vscode').output)
    expect(converted.servers.worker.env.WORKER_KEY).toBe('${input:WORKER_KEY}')
    expect(converted.inputs).toEqual([{ id: 'WORKER_KEY', type: 'promptString', description: 'WORKER_KEY', password: true }])
    converted.inputs[0].description = 'Use your workspace key'
    const isolated = JSON.parse(translate(parseConfig(JSON.stringify(converted)), 'vscode', 'worker').output)
    expect(isolated.inputs).toEqual(converted.inputs)
  })

  it('maps HTTP/SSE and Codex remote header references', () => {
    const source = parseConfig(JSON.stringify({
      mcpServers: {
        docs: { url: 'https://example.test/mcp', headers: { Authorization: 'Bearer ${env:DOCS_TOKEN}', 'X-Api-Key': '${env:DOCS_KEY}' } },
        feed: { url: 'https://example.test/sse', type: 'sse' },
      },
    }), 'cursor')
    const codex = translate(source, 'codex')
    expect(codex.output).toContain('bearer_token_env_var = "DOCS_TOKEN"')
    expect(codex.output).toContain('env_http_headers')
    expect(codex.notes).toContainEqual({ code: 'sse', server: 'feed' })
    const inferred = parseConfig(codex.output)
    expect(inferred.client).toBe('codex')
    expect(inferred.issues).toEqual([])
    const vscode = JSON.parse(translate(inferred, 'vscode').output)
    expect(vscode.servers.docs.headers.Authorization).toBe('Bearer ${input:DOCS_TOKEN}')
    expect(vscode.servers.docs.headers['X-Api-Key']).toBe('${input:DOCS_KEY}')
    const gemini = JSON.parse(translate(source, 'gemini').output)
    expect(gemini.mcpServers.docs.httpUrl).toBe('https://example.test/mcp')
    expect(gemini.mcpServers.feed.url).toBe('https://example.test/sse')
    expect(parseConfig(JSON.stringify(gemini)).servers.map(server => server.transport)).toEqual(['http', 'sse'])
  })

  it('preserves applicable disable and approval metadata', () => {
    const model = parseConfig('{"mcpServers":{"worker":{"command":"node","disabled":true,"autoApprove":["read"]}}}', 'roo')
    const cline = JSON.parse(translate(model, 'cline').output)
    expect(cline.mcpServers.worker).toMatchObject({ disabled: true, alwaysAllow: ['read'] })
    const codex = translate(model, 'codex')
    expect(codex.output).toContain('enabled = false')
    expect(codex.notes).toContainEqual({ code: 'permissions', server: 'worker' })
    expect(parseConfig(codex.output).servers[0].disabled).toBe(true)
  })

  it('emits each remote transport dialect and honors Gemini exclusions', () => {
    const model = parseConfig('{"mcpServers":{"remote":{"url":"https://example.test/mcp","disabled":true}}}', 'cursor')
    expect(JSON.parse(translate(model, 'cline').output).mcpServers.remote.type).toBe('streamableHttp')
    expect(JSON.parse(translate(model, 'roo').output).mcpServers.remote.type).toBe('streamable-http')
    const gemini = JSON.parse(translate(model, 'gemini').output)
    expect(gemini.mcp.excluded).toEqual(['remote'])
    expect(parseConfig(JSON.stringify(gemini)).servers[0].disabled).toBe(true)
    expect(parseConfig('{"mcpServers":{"legacy":{"url":"https://example.test/sse"}}}', 'cline').servers[0].transport).toBe('sse')
  })

  it('omits a disabled server from a complete output when disablement cannot be represented', () => {
    const model = parseConfig('{"mcpServers":{"worker":{"command":"node","disabled":true}}}', 'roo')
    const result = translate(model, 'vscode')
    expect(JSON.parse(result.output).servers).toEqual({})
    expect(result.notes).toContainEqual({ code: 'disabled', server: 'worker' })
    expect(JSON.parse(translate(model, 'vscode', 'worker').output).servers.worker.command).toBe('node')
  })

  it('retains settings outside the server table when editing within a client', () => {
    const model = parseConfig('model = "custom-model"\n[mcp_servers.worker]\ncommand = "node"\n')
    const updated = updateServer(model, 'worker', row => ({ ...row, enabled: false }))
    expect(parseConfig(updated).raw.model).toBe('custom-model')
    expect(parseConfig(updated).servers[0].disabled).toBe(true)
  })

  it('detects recognizable layouts and flags shared JSON formats as ambiguous', () => {
    expect(parseConfig('{"servers":{}}').client).toBe('vscode')
    expect(parseConfig(claude).ambiguous).toBe(true)
    expect(parseConfig(claude, 'auto', 'claude_desktop_config.json').client).toBe('claude')
    expect(parseConfig(claude, 'auto', '.roo/mcp.json').client).toBe('roo')
    expect(parseConfig('mcp_servers = {}', 'auto', 'config.toml').client).toBe('codex')
  })

  it('does not lose own properties with special names', () => {
    const model = parseConfig('{"mcpServers":{"__proto__":{"command":"node","env":{"constructor":"value"}}}}')
    expect(model.servers[0].name).toBe('__proto__')
    expect(Object.hasOwn(JSON.parse(translate(model, 'vscode').output).servers, '__proto__')).toBe(true)
  })
})

describe('schema validation', () => {
  it('validates fields and points to the affected lines', () => {
    const model = parseConfig(`{
  "servers": {
    "local": { "type": "stdio", "args": [true] },
    "remote": { "type": "http", "url": "file:///etc/hosts" },
    "bad": { "type": "other", "command": "node" }
  }
}`)
    expect(model.issues.map(issue => [issue.code, issue.line])).toEqual([['command', 3], ['field', 3], ['url', 4], ['transport', 5]])
  })

  it('reports malformed JSON and TOML and a wrong root', () => {
    expect(parseConfig('{\n "servers": }').issues[0]).toMatchObject({ code: 'syntax', line: 2 })
    expect(parseConfig('[mcp_servers.bad]\ncommand =').issues[0].code).toBe('syntax')
    expect(parseConfig('{"unrelated":{}}').issues[0].code).toBe('root')
  })

  it('locates missing commands in the matching TOML table', () => {
    const model = parseConfig('model = "test"\n\n[mcp_servers.worker]\nenv = { FOO = "bar" }')
    expect(model.issues[0]).toMatchObject({ code: 'command', line: 3, column: 1 })
  })
})
