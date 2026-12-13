import { execFile, spawnSync } from 'node:child_process'
import { createServer, type ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { estimateSchemaTokens, splitCommand } from './inspect'

const bin = fileURLToPath(new URL('../../bin/mcpatlas.js', import.meta.url))
const fixture = fileURLToPath(new URL('../../test/fixtures/mcp-stdio.mjs', import.meta.url))
const command = JSON.stringify(process.execPath) + ' ' + JSON.stringify(fixture)
const cli = (...args: string[]) => spawnSync(process.execPath, [bin, 'inspect', ...args], { encoding: 'utf8', timeout: 4000 })

it('parses quoted commands without invoking a shell', () => {
  expect(splitCommand('node "dir with spaces/server.js" --label \'two words\' "" x\\ y')).toEqual(['node', 'dir with spaces/server.js', '--label', 'two words', '', 'x y'])
  expect(splitCommand('"C:\\Program Files\\Node\\node.exe" script.js')[0]).toBe('C:\\Program Files\\Node\\node.exe')
  expect(() => splitCommand('node "unfinished')).toThrow(/Unclosed/)
  expect(() => splitCommand('node server.js | cat')).toThrow(/Shell operators/)
})

it('estimates serialized UTF-8 schema size', () => {
  expect(estimateSchemaTokens('🔑')).toBe(2)
  const table = { type: 'object', properties: {} }
  expect(estimateSchemaTokens(table)).toBe(Math.ceil(JSON.stringify(table).length / 4))
})

it('initializes stdio, traverses pages, collects capabilities and calls one named tool', () => {
  const result = cli(command, '--call', 'echo', '--args', '{"text":"hello"}', '--json')
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  const report = JSON.parse(result.stdout)
  expect(report).toMatchObject({
    transport: 'stdio', server: { name: 'atlas-fixture' }, toolCount: 2, overTokenBudget: true, tokenBudget: 4000,
    tools: [{ name: 'echo', inputSchema: { type: 'object' } }, { name: 'large', inputSchema: { type: 'object' } }],
    resources: [{ name: 'demo' }], prompts: [{ name: 'greet' }], call: { tool: 'echo', result: { content: [{ text: 'hello' }] } },
  })
  expect(report.handshakeMs).toBeGreaterThanOrEqual(0)
  expect(report.estimatedSchemaTokens).toBeGreaterThan(4000)
  expect(cli(command).stdout).toContain('Warning: tool schemas exceed 4000')
})

it('validates call arguments and propagates failure status', () => {
  expect(cli(command, '--args', '{}').status).toBe(2)
  expect(cli(command, '--call', 'echo', '--args', '[]').stderr).toContain('JSON object')
  expect(cli(command, '--call', 'echo', '--args', '{"text":"fail"}').status).toBe(1)
  const hung = JSON.stringify(process.execPath) + ' -e "setInterval(() => {}, 1000)"'
  expect(cli(hung, '--timeout', '30').stderr).toContain('Timed out')
})

it.each(['http', 'sse'])('inspects a local %s endpoint and closes the session', async transport => {
  let events: ServerResponse | undefined
  let protocolSeen = false
  let disconnected = false
  const server = createServer(async (request, response) => {
    if (request.method === 'DELETE') {
      disconnected = request.headers['mcp-session-id'] === 'atlas-test'
      response.writeHead(204).end()
      return
    }
    if (transport === 'sse' && request.url === '/mcp') {
      if (request.method === 'POST') { response.writeHead(405).end(); return }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write('event: endpoint\ndata: /messages\n\n')
      events = response
      response.once('close', () => { disconnected = true })
      return
    }
    const parts = []
    for await (const part of request) parts.push(part)
    const { id, method, params } = JSON.parse(Buffer.concat(parts).toString('utf8'))
    if (method === 'notifications/initialized') {
      response.writeHead(202).end()
      return
    }
    if (transport === 'http' && method === 'tools/list') {
      protocolSeen = request.headers['mcp-session-id'] === 'atlas-test' && request.headers['mcp-protocol-version'] === '2025-11-25'
    }
    const result = method === 'initialize' ? {
      protocolVersion: params.protocolVersion, serverInfo: { name: 'mock-http', version: '1.0' }, capabilities: { tools: {} },
    } : method === 'tools/list' ? { tools: [{ name: 'echo', inputSchema: { type: 'object' } }] } : undefined
    const rpc = JSON.stringify({ jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32601, message: 'Unsupported' } }) })
    if (transport === 'sse') {
      events!.write(`event: message\ndata: ${rpc}\n\n`)
      response.writeHead(202).end()
    } else if (method === 'tools/list') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`id: start\r\ndata:\r\n\r\ndata: ${rpc}\r\n\r\n`)
    } else {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'atlas-test' }).end(rpc)
    }
  })
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing test port')
    const output = await new Promise<string>((resolve, reject) =>
      execFile(process.execPath, [bin, 'inspect', '--url', `http://127.0.0.1:${address.port}/mcp`, '--json', '--timeout', '2000'],
        { timeout: 3500 }, (error, stdout, stderr) => error ? reject(new Error(stderr || error.message)) : resolve(stdout)))
    expect(JSON.parse(output)).toMatchObject({ transport, toolCount: 1, resources: [], prompts: [] })
    if (transport === 'http') expect(protocolSeen).toBe(true)
    await expect.poll(() => disconnected).toBe(true)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
