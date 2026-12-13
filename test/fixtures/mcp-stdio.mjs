import { createInterface } from 'node:readline'

const input = createInterface({ input: process.stdin })
let initialized = false
for await (const line of input) {
  const { id, method, params } = JSON.parse(line)
  if (method === 'notifications/initialized') {
    initialized = true
    continue
  }
  if (id === undefined) continue
  let result
  switch (method) {
    case 'initialize':
      result = { protocolVersion: params.protocolVersion, serverInfo: { name: 'atlas-fixture', version: '1.0' }, capabilities: { tools: {}, resources: {}, prompts: {} } }
      break
    case 'tools/list':
      if (!initialized) process.exit(3)
      result = params?.cursor ? {
        tools: [{ name: 'large', inputSchema: { type: 'object', description: 'x'.repeat(16000) } }],
      } : {
        tools: [{ name: 'echo', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }],
        nextCursor: 'page-two',
      }
      break
    case 'resources/list': result = { resources: [{ uri: 'test://demo', name: 'demo' }] }; break
    case 'prompts/list': result = { prompts: [{ name: 'greet' }] }; break
    case 'tools/call': result = { content: [{ type: 'text', text: params.arguments.text }], isError: params.arguments.text === 'fail' }; break
    default:
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method' } }) + '\n')
      continue
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}
