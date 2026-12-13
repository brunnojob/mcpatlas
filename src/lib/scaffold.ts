import { clients, extension, parseConfig, translate, type Client } from './mcp-translator'

export const validName = (name: string) => /^[a-z][a-z0-9-]{0,63}$/.test(name)

export type ScaffoldLanguage = 'typescript' | 'python'

export const pythonInterpreter = (path: string) => {
  const directory = path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  return /^[A-Za-z]:|^\\/.test(path) ? directory + '.venv\\Scripts\\python.exe' : directory + '.venv/bin/python'
}

export function scaffold(
  name: string, tool: string, path: string, client: Client, language: ScaffoldLanguage = 'typescript', interpreter?: string,
): Record<string, string> {
  if (!validName(name) || !validName(tool)) return {}
  const command = language === 'python' ? interpreter?.trim() || pythonInterpreter(path) : 'node'
  const source = JSON.stringify({ mcpServers: { [name]: { command, args: [path] } } })
  const output = translate(parseConfig(source, 'claude'), client).output
  const configFile = `client-config.${extension(client)}`
  if (language === 'python') return { ...pythonProject(name, tool, client, configFile), [configFile]: output }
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
    [configFile]: output,
    '.gitignore': 'node_modules/\ndist/\n.env\n',
  }
}

function pythonProject(name: string, tool: string, client: Client, configFile: string) {
  const dependency = 'mcp>=1.26,<2'
  return {
    'pyproject.toml': `[project]
name = "${name}"
version = "0.1.0"
requires-python = ">=3.10"
dependencies = ["${dependency}"]

[build-system]
requires = ["setuptools>=68"]
build-backend = "setuptools.build_meta"

[tool.setuptools]
py-modules = ["server"]
`,
    'requirements.txt': dependency + '\n',
    'server.py': `"""An MCP stdio server with a typed echo tool."""
from mcp.server.fastmcp import FastMCP

server = FastMCP("${name}")


@server.tool(name="${tool}")
def echo_text(text: str) -> str:
    """Echo the text supplied by the client."""
    return text


if __name__ == "__main__":
    server.run(transport="stdio")
`,
    'README.md': `# ${name}

Requires Python 3.10 or later. Run these commands inside the extracted project.

\`\`\`sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
\`\`\`

On Windows, use \`py -m venv .venv\` and \`.venv\\Scripts\\python.exe\` for the last two commands.

Merge \`${configFile}\` into \`${clients[client].path}\`. Set the interpreter and \`server.py\` to their actual absolute paths. The server exposes the \`${tool}\` tool over stdio. Keep stdout reserved for MCP messages.
`,
    '.gitignore': '.venv/\n__pycache__/\n*.egg-info/\n.env\n',
  }
}
