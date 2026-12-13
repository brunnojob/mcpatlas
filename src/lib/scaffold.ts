import { clients, parseConfig, translate, type Client } from './mcp-translator'

export const validName = (name: string) => /^[a-z][a-z0-9-]{0,63}$/.test(name)

export function scaffold(name: string, tool: string, path: string, client: Client): Record<string, string> {
  if (!validName(name) || !validName(tool)) return {}
  const source = JSON.stringify({ mcpServers: { [name]: { command: 'node', args: [path] } } })
  const output = translate(parseConfig(source, 'claude'), client).output
  return {
    'package.json': JSON.stringify({
      name, version: '0.1.0', private: true, type: 'module', scripts: { build: 'tsc', start: 'node dist/index.js' },
      dependencies: { '@modelcontextprotocol/sdk': '^1.26.0', zod: '^3.25.76' }, devDependencies: { '@types/node': '^22.0.0', typescript: '~5.9.3' },
    }, null, 2),
    'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', outDir: 'dist', rootDir: 'src', strict: true, skipLibCheck: true }, include: ['src'] }, null, 2),
    'src/index.ts': `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const server = new McpServer({ name: '${name}', version: '0.1.0' })

server.registerTool('${tool}', {
  description: 'Echo text supplied by the client',
  inputSchema: { text: z.string() },
}, ({ text }) => ({ content: [{ type: 'text', text }] }))

await server.connect(new StdioServerTransport())
`,
    'README.md': `# ${name}\n\nInstall and build with \`npm install\` and \`npm run build\`.\n\nUpdate the absolute path to \`dist/index.js\` and merge the generated client configuration into \`${clients[client].path}\`.\n`,
    [client === 'codex' ? 'client-config.toml' : 'client-config.json']: output,
    '.gitignore': 'node_modules/\ndist/\n.env\n',
  }
}
