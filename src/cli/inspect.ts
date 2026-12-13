import { parseArgs } from 'node:util'
import { isRecord } from '../lib/mcp-translator'
import { HttpStatus, httpWire, sseWire, stdioWire, type Message, type Wire } from './mcp-wire'

const protocolVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const tokenBudget = 4000

export function splitCommand(command: string): string[] {
  const words: string[] = []
  let word = ''
  let quote = ''
  let active = false
  for (let i = 0; i < command.length; i++) {
    const char = command[i]
    const next = command[i + 1]
    if (char === '\\' && quote !== "'" && next && (quote ? ['"', '\\'].includes(next) : /[\s"'\\]/.test(next))) {
      word += next
      i++
    } else if (quote) {
      if (char === quote) quote = ''
      else word += char
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (/\s/.test(char)) {
      if (active) words.push(word)
      word = ''
      active = false
      continue
    } else if (';&|<>`'.includes(char)) {
      throw new Error('Use one executable and arguments. Shell operators need quoting when intended as literal arguments.')
    } else {
      word += char
    }
    active = true
  }
  if (quote) throw new Error('Unclosed quote in the MCP server command.')
  if (active) words.push(word)
  if (!words[0]) throw new Error('Supply an MCP server executable.')
  return words
}

export function estimateSchemaTokens(schema: unknown) {
  return Math.ceil(Buffer.byteLength(JSON.stringify(schema) ?? '', 'utf8') / 4)
}

class RpcError extends Error {
  constructor(readonly code: unknown, method: string) { super(`${method} failed with JSON-RPC error ${typeof code === 'number' ? code : 'unknown'}.`) }
}

class Connection {
  wire!: Wire
  private nextId = 0
  private failure?: Error
  private pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: unknown) => void; method: string }>()
  constructor(private timeout: number) {}

  receive = (data: unknown) => {
    if (!isRecord(data) || data.jsonrpc !== '2.0') return
    if (typeof data.method === 'string' && (typeof data.id === 'string' || typeof data.id === 'number')) {
      const body = data.method === 'ping' ? { result: {} } : { error: { code: -32601, message: 'Method not supported' } }
      void this.wire.send({ jsonrpc: '2.0', id: data.id, ...body }).catch(this.fail)
      return
    }
    if (typeof data.id !== 'number') return
    const pending = this.pending.get(data.id)
    if (!pending) return
    if (isRecord(data.error)) pending.reject(new RpcError(data.error.code, pending.method))
    else if (Object.hasOwn(data, 'result')) pending.resolve(data.result)
    else pending.reject(new Error(`Malformed JSON-RPC response to ${pending.method}.`))
  }

  fail = (error: Error) => {
    this.failure ??= error
    for (const pending of this.pending.values()) pending.reject(error)
  }

  async request(method: string, params?: Message) {
    if (this.failure) throw this.failure
    const id = ++this.nextId
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise<unknown>((resolve, reject) => {
        this.pending.set(id, { resolve, reject, method })
        timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}.`)), this.timeout)
        void this.wire.send({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }).catch(reject)
      })
    } finally {
      clearTimeout(timer)
      this.pending.delete(id)
    }
  }

  notify(method: string) { return this.wire.send({ jsonrpc: '2.0', method }) }
}

async function list(connection: Connection, capability: string, advertised: unknown) {
  const method = `${capability}/list`
  const items: Message[] = []
  const seen = new Set<string>()
  let cursor: string | undefined
  for (;;) {
    let response
    try {
      response = await connection.request(method, cursor ? { cursor } : undefined)
    } catch (error) {
      if (!cursor && !advertised && error instanceof RpcError && error.code === -32601) return items
      throw error
    }
    const page = isRecord(response) ? response[capability] : undefined
    if (!Array.isArray(page) || !page.every(isRecord)) throw new Error(`Invalid ${method} response.`)
    items.push(...page)
    const next = isRecord(response) ? response.nextCursor : undefined
    if (next === undefined || next === null) return items
    if (typeof next !== 'string' || !next || seen.has(next) || seen.size === 100) {
      throw new Error(`Invalid or excessive pagination for ${method}.`)
    }
    seen.add(next)
    cursor = next
  }
}

interface InspectOptions {
  argv?: string[]
  url?: URL
  timeout: number
  tool?: string
  args?: Message
}

async function inspectServer(options: InspectOptions, version: string) {
  let connection = new Connection(options.timeout)
  const initialize = () => connection.request('initialize', {
    protocolVersion: protocolVersions[0], capabilities: {}, clientInfo: { name: 'MCPAtlas', version },
  })
  const started = performance.now()
  if (options.url) connection.wire = httpWire(options.url, options.timeout, connection.receive)
  else connection.wire = stdioWire(options.argv!, connection.receive, connection.fail)
  try {
    let initialized: unknown
    try {
      initialized = await initialize()
    } catch (error) {
      if (!options.url || !(error instanceof HttpStatus) || ![400, 404, 405].includes(error.status)) throw error
      await connection.wire.close()
      const legacy = new Connection(options.timeout)
      legacy.wire = await sseWire(options.url, options.timeout, legacy.receive, legacy.fail)
      connection = legacy
      initialized = await initialize()
    }
    const handshakeMs = Math.round((performance.now() - started) * 100) / 100
    if (!isRecord(initialized) || typeof initialized.protocolVersion !== 'string' || !protocolVersions.includes(initialized.protocolVersion) ||
        !isRecord(initialized.serverInfo) || !isRecord(initialized.capabilities)) {
      throw new Error('Server returned an invalid or unsupported MCP initialize response.')
    }
    connection.wire.protocol?.(initialized.protocolVersion)
    await connection.notify('notifications/initialized')
    const tools = (await list(connection, 'tools', initialized.capabilities.tools)).map(tool => {
      if (typeof tool.name !== 'string' || !isRecord(tool.inputSchema)) throw new Error('Server returned an invalid tool schema.')
      return { ...tool, name: tool.name, inputSchema: tool.inputSchema, estimatedSchemaTokens: estimateSchemaTokens(tool.inputSchema) }
    })
    const resources = await list(connection, 'resources', initialized.capabilities.resources)
    const prompts = await list(connection, 'prompts', initialized.capabilities.prompts)
    const estimatedSchemaTokens = tools.reduce((total, tool) => total + tool.estimatedSchemaTokens, 0)
    let call: { tool: string; result: unknown } | undefined
    if (options.tool) {
      if (!tools.some(tool => tool.name === options.tool)) throw new Error('The requested tool is not in the server’s tool list.')
      const result = await connection.request('tools/call', { name: options.tool, arguments: options.args ?? {} })
      call = { tool: options.tool, result }
    }
    return {
      transport: connection.wire.kind, handshakeMs, protocolVersion: initialized.protocolVersion, server: initialized.serverInfo,
      toolCount: tools.length, tools, resources, prompts, estimatedSchemaTokens, tokenBudget,
      overTokenBudget: estimatedSchemaTokens > tokenBudget, ...(call ? { call } : {}),
    }
  } finally {
    await connection.wire.close()
  }
}

export async function inspect(args: string[], version: string) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: {
      url: { type: 'string' }, call: { type: 'string' }, args: { type: 'string' }, json: { type: 'boolean' }, timeout: { type: 'string' },
    },
  })
  if ((values.url === undefined ? positionals.length !== 1 : positionals.length !== 0) || (values.args !== undefined && !values.call) || values.call === '') {
    throw new Error('Supply one quoted command or --url, and use --args only with --call.')
  }
  const timeout = values.timeout === undefined ? 10000 : Number(values.timeout)
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120000) throw new Error('--timeout must be 1–120000 milliseconds.')
  let toolArgs: Message | undefined
  if (values.args !== undefined) {
    let parsed: unknown
    try { parsed = JSON.parse(values.args) } catch { throw new Error('--args must be a JSON object.') }
    if (!isRecord(parsed)) throw new Error('--args must be a JSON object.')
    toolArgs = parsed
  }
  let url: URL | undefined
  if (values.url !== undefined) {
    try { url = new URL(values.url) } catch { throw new Error('--url must be an HTTP or HTTPS URL.') }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('--url must use HTTP or HTTPS without embedded credentials.')
  }
  const report = await inspectServer({ url, argv: url ? undefined : splitCommand(positionals[0]), timeout, tool: values.call, args: toolArgs }, version)
  if (values.json) console.log(JSON.stringify(report, null, 2))
  else {
    console.log(`MCP handshake: ${report.handshakeMs} ms (${report.transport}, ${report.protocolVersion})`)
    console.log(`Tools: ${report.toolCount} · Resources: ${report.resources.length} · Prompts: ${report.prompts.length}`)
    console.log(`Estimated schema tokens: ${report.estimatedSchemaTokens} (UTF-8 bytes ÷ 4, rounded per schema)`)
    if (report.overTokenBudget) console.log(`Warning: tool schemas exceed ${report.tokenBudget} estimated tokens.`)
    for (const tool of report.tools) console.log(JSON.stringify({ name: tool.name, estimatedSchemaTokens: tool.estimatedSchemaTokens, inputSchema: tool.inputSchema }, null, 2))
    if (report.resources.length) console.log('Resources:\n' + JSON.stringify(report.resources, null, 2))
    if (report.prompts.length) console.log('Prompts:\n' + JSON.stringify(report.prompts, null, 2))
    if (report.call) console.log('Tool response:\n' + JSON.stringify(report.call.result, null, 2))
  }
  return isRecord(report.call?.result) && report.call.result.isError === true ? 1 : 0
}
