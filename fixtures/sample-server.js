// Local issue-tracker fixture for the recorded demo.
import { createInterface } from 'node:readline'

const issues = [
  { id: 'MCP-17', title: 'Rotate the sandbox API key', status: 'open' },
  { id: 'MCP-18', title: 'Pin the MCP launcher version', status: 'done' },
]
const tools = [
  {
    name: 'search_issues',
    description: 'Search the local issue tracker by title',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'get_issue',
    description: 'Read a local issue by its ID',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
]

function respond(method, params) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: params.protocolVersion,
        serverInfo: { name: 'demo-issue-tracker', version: '1.0.0' },
        capabilities: { tools: {}, resources: {}, prompts: {} },
      }
    case 'tools/list': return { tools }
    case 'resources/list':
      return { resources: [{ uri: 'issues://local', name: 'Local issues', mimeType: 'application/json' }] }
    case 'resources/read':
      return { contents: [{ uri: 'issues://local', mimeType: 'application/json', text: JSON.stringify(issues) }] }
    case 'prompts/list':
      return { prompts: [{ name: 'summarize_issues', description: 'Summarize the open issues' }] }
    case 'prompts/get':
      return { messages: [{ role: 'user', content: { type: 'text', text: 'Summarize the open issues in the local issue tracker.' } }] }
    case 'tools/call': {
      const { name, arguments: args = {} } = params
      if (name === 'get_issue' && typeof args.id === 'string') {
        const issue = issues.find(item => item.id === args.id)
        return { isError: !issue, content: [{ type: 'text', text: issue ? JSON.stringify(issue) : 'Issue not found.' }] }
      }
      if (name === 'search_issues' && typeof args.query === 'string') {
        const matches = issues.filter(item => item.title.toLowerCase().includes(args.query.toLowerCase()))
        return { content: [{ type: 'text', text: JSON.stringify(matches) }] }
      }
      return { isError: true, content: [{ type: 'text', text: 'Unknown tool or invalid arguments.' }] }
    }
    default: return undefined
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
for await (const line of input) {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) continue
  const result = respond(method, params)
  const reply = result === undefined ? { error: { code: -32601, message: 'Method not found' } } : { result }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...reply }) + '\n')
}
