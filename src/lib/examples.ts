import { type Client } from './mcp-translator'

const config = (mcpServers: object) => JSON.stringify({ mcpServers }, null, 2)

export const examples = [
  {
    id: 'full-stack',
    title: 'Full-Stack Dev Stack',
    description: ['GitHub, Postgres, Filesystem, and Playwright. Includes a demo secret to audit.', 'GitHub, Postgres, Filesystem e Playwright. Inclui um segredo de demonstração.'],
    tags: ['4 servers', 'Secret demo'],
    client: 'claude',
    target: 'vscode',
    text: config({
      github: {
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        env: { GITHUB_TOKEN: 'ghp_MCPAtlasDemoToken00000000000000000000' },
      },
      postgres: {
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-postgres@0.6.2', '${POSTGRES_URL}'],
        env: { POSTGRES_URL: '${DATABASE_URL}' },
      },
      filesystem: {
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem@2025.1.14', '/workspace'],
      },
      playwright: {
        command: 'npx',
        args: ['-y', '@playwright/mcp@0.0.68'],
      },
    }),
  },
  {
    id: 'multi-agent',
    title: 'Multi-Agent Cursor + Codex Setup',
    description: ['Translate a shared pair of servers from Cursor JSON to Codex TOML.', 'Traduza dois servidores compartilhados do JSON do Cursor para TOML do Codex.'],
    tags: ['2 servers', 'JSON ↔ TOML'],
    client: 'cursor',
    target: 'codex',
    text: config({
      docs: { url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer ${env:DOCS_TOKEN}' } },
      memory: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory@2025.1.14'] },
    }),
  },
  {
    id: 'minimal',
    title: 'Minimal Local-First Setup',
    description: ['A small setup with SQLite, Fetch, and Memory for local development.', 'Uma configuração pequena com SQLite, Fetch e Memory para desenvolvimento local.'],
    tags: ['3 servers', 'Local stdio'],
    client: 'claude',
    target: 'gemini',
    text: config({
      sqlite: { command: 'uvx', args: ['mcp-server-sqlite', '--db-path', '/workspace/data.db'] },
      fetch: { command: 'uvx', args: ['mcp-server-fetch'] },
      memory: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory@2025.1.14'] },
    }),
  },
] satisfies { id: string; title: string; description: string[]; tags: string[]; client: Client; target: Client; text: string }[]
