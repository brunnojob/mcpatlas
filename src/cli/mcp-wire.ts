import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

export type Message = Record<string, unknown>
export interface Wire {
  readonly kind: 'stdio' | 'http' | 'sse'
  send(message: Message): Promise<void>
  close(): Promise<void>
  protocol?(version: string): void
}
type Receive = (value: unknown) => void
type Failed = (error: Error) => void
const maxMessage = 4 * 1024 * 1024
const asError = (error: unknown) => error instanceof Error ? error : new Error(String(error))
const parseMessage = (text: string): unknown => {
  if (text.length > maxMessage) throw new Error('MCP message exceeded the size limit.')
  try { return JSON.parse(text) } catch { throw new Error('Server sent invalid JSON-RPC JSON.') }
}

export function stdioWire(argv: string[], receive: Receive, failed: Failed): Wire {
  const [command, ...args] = argv
  const child = spawn(command, args, { shell: false, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  lines.on('line', line => {
    if (!line.trim()) return
    try { receive(parseMessage(line)) } catch (error) { failed(asError(error)) }
  })
  child.on('error', failed)
  child.stdin.on('error', failed)
  child.stdout.on('error', failed)
  child.on('close', code => failed(new Error(`MCP server exited (code ${code ?? 'unknown'}).`)))
  return {
    kind: 'stdio',
    send: message => new Promise<void>((done, reject) =>
      child.stdin.write(JSON.stringify(message) + '\n', error => error ? reject(error) : done())),
    async close() {
      lines.close()
      child.stdin.end()
      child.stdout.destroy()
      if (child.exitCode !== null || !child.pid) return
      await new Promise<void>(done => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); done() }, 250)
        child.once('exit', () => { clearTimeout(timer); done() })
        child.kill()
      })
    },
  }
}

async function readSse(response: Response, handle: (event: string, data: string) => boolean) {
  if (!response.body) throw new Error('MCP SSE response had no body.')
  const body = Readable.from(response.body as unknown as AsyncIterable<Uint8Array>)
  const lines = createInterface({ input: body, crlfDelay: Infinity })
  let event = 'message'
  let chunks: string[] = []
  let size = 0
  try {
    for await (const line of lines) {
      if (!line) {
        const data = chunks.join('\n')
        if (data.trim() && handle(event, data)) return true
        event = 'message'
        chunks = []
        size = 0
      } else if (line.startsWith('event:')) event = line.slice(6).trimStart()
      else if (line.startsWith('data:')) {
        const part = line.slice(5).replace(/^ /, '')
        size += part.length + 1
        if (size > maxMessage) throw new Error('MCP message exceeded the size limit.')
        chunks.push(part)
      }
    }
    return false
  } finally {
    lines.close()
    body.destroy()
  }
}

async function readJson(response: Response) {
  if (!response.body) throw new Error('MCP JSON response had no body.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return parseMessage(text + decoder.decode())
      size += chunk.value.byteLength
      if (size > maxMessage) throw new Error('MCP message exceeded the size limit.')
      text += decoder.decode(chunk.value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export class HttpStatus extends Error {
  constructor(readonly status: number) { super(`MCP endpoint returned HTTP ${status}.`) }
}

export function httpWire(url: URL, timeout: number, receive: Receive): Wire {
  const closed = new AbortController()
  let session: string | null = null
  let version: string | undefined
  const headers = () => ({
    Accept: 'application/json, text/event-stream',
    ...(session ? { 'Mcp-Session-Id': session } : {}),
    ...(version ? { 'MCP-Protocol-Version': version } : {}),
  })
  return {
    kind: 'http',
    protocol: value => { version = value },
    async send(message) {
      const response = await fetch(url, {
        method: 'POST', redirect: 'error', headers: { ...headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify(message), signal: AbortSignal.any([closed.signal, AbortSignal.timeout(timeout)]),
      })
      if (!response.ok) {
        await response.body?.cancel()
        throw new HttpStatus(response.status)
      }
      session = response.headers.get('Mcp-Session-Id') ?? session
      const expectsReply = message.id !== undefined && typeof message.method === 'string'
      if (!expectsReply || response.status === 202 || response.status === 204) {
        await response.body?.cancel()
        if (expectsReply) throw new Error('MCP HTTP request was accepted without a response.')
        return
      }
      const contentType = response.headers.get('content-type') ?? ''
      if (contentType.includes('text/event-stream')) {
        const matched = await readSse(response, (_event, data) => {
          const item = parseMessage(data) as Message | null
          receive(item)
          return item !== null && typeof item === 'object' && item.id === message.id && ('result' in item || 'error' in item)
        })
        if (!matched) throw new Error('MCP HTTP event stream ended before the response.')
      } else if (contentType.includes('application/json')) receive(await readJson(response))
      else {
        await response.body?.cancel()
        throw new Error('MCP HTTP endpoint must return JSON or an event stream.')
      }
    },
    async close() {
      closed.abort()
      if (!session) return
      try {
        const response = await fetch(url, { method: 'DELETE', headers: headers(), signal: AbortSignal.timeout(Math.min(timeout, 1000)), redirect: 'error' })
        await response.body?.cancel()
      } catch { /* Session cleanup is best effort. */ }
    },
  }
}

export async function sseWire(url: URL, timeout: number, receive: Receive, failed: Failed): Promise<Wire> {
  const closed = new AbortController()
  const expired = setTimeout(() => closed.abort(new Error('Timed out waiting for the MCP SSE endpoint.')), timeout)
  const endpoint = new Promise<URL>((done, reject) => {
    closed.signal.addEventListener('abort', () => reject(closed.signal.reason), { once: true })
    void (async () => {
      const response = await fetch(url, { headers: { Accept: 'text/event-stream' }, redirect: 'error', signal: closed.signal })
      if (!response.ok) throw new HttpStatus(response.status)
      if (!response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Expected an MCP SSE event stream.')
      await readSse(response, (event, data) => {
        if (event === 'endpoint') {
          const address = new URL(data, url)
          if (address.origin !== url.origin || address.username || address.password) throw new Error('MCP SSE message endpoint must stay on the configured origin.')
          done(address)
        } else if (event === 'message') receive(parseMessage(data))
        return false
      })
      throw new Error('MCP SSE event stream closed.')
    })().catch(error => {
      reject(error)
      if (!closed.signal.aborted) failed(asError(error))
    })
  })
  try {
    const address = await endpoint
    return {
      kind: 'sse',
      async send(message) {
        const response = await fetch(address, {
          method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(message), signal: AbortSignal.any([closed.signal, AbortSignal.timeout(timeout)]),
        })
        await response.body?.cancel()
        if (!response.ok) throw new HttpStatus(response.status)
      },
      async close() { closed.abort() },
    }
  } catch (error) {
    closed.abort()
    throw error
  } finally {
    clearTimeout(expired)
  }
}
