# MCPAtlas

MCPAtlas is a local-first tool for translating Model Context Protocol (MCP) configurations, auditing configuration security, mapping server topology, and scaffolding stdio servers. The interface opens in English and includes a Brazilian Portuguese language switch.

## Run locally

Use Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

The terminal prints the development URL. Use `npm run build` to generate `dist/` and `npm run preview` to review the production build. Deploy the contents of `dist/` to any static host.

## What you can do

- **Translate.** Paste or upload JSON, JSONC, or TOML, choose a destination client, and copy the generated configuration. The side-by-side diff identifies inserted and removed lines and lists client-specific changes. When the same JSON schema belongs to several clients, select the source manually if client-specific settings matter.
- **Audit.** Inspect inline credential patterns, shell commands, relative paths, unpinned `npx` packages, broad permissions, remote HTTP endpoints, and schema errors. Findings link to the affected source line. The score starts at 100 and deducts 15 for each critical finding and 7 for each warning. Syntax and root errors leave the score unavailable.
- **Sanitize.** Replace detected credential values with client-appropriate references, including masked VS Code inputs and native Codex environment header references when applicable. The resulting placeholders still need values in the client environment or its input prompt. Review mixed or unsupported placeholders before use.
- **Map.** Select a server on the topology canvas to inspect its transport, health, environment, and declared tool permissions. Edit variables, toggle the server, sanitize its values, or copy a configuration containing only that server. The map uses declarations in the file and performs no tool discovery.
- **Scaffold.** Download a TypeScript stdio server project with a typed echo tool, build scripts, and a configuration for the chosen client. The generated project uses the official MCP TypeScript SDK and runs separately from MCPAtlas.
- **Save and restore.** Workspaces and agent profiles save automatically. To retain an audit in the history, select **Save audit snapshot** on the audit screen. Export or import a versioned JSON backup with **Backup**.

## Client formats

| Client | Format and root | Suggested destination |
| --- | --- | --- |
| Claude Desktop | JSON `mcpServers` | `claude_desktop_config.json` |
| Claude Code | JSON `mcpServers` | `~/.claude.json` for user-scoped or `.mcp.json` for project-scoped configuration |
| Cursor | JSON `mcpServers` | `.cursor/mcp.json` |
| VS Code / GitHub Copilot | JSONC `servers` plus optional `inputs` | `.vscode/mcp.json` |
| Windsurf | JSON `mcpServers` | `~/.codeium/windsurf/mcp_config.json` |
| Cline | JSON `mcpServers` | `cline_mcp_settings.json` opened through Cline settings |
| Roo Code | JSON `mcpServers` | `.roo/mcp.json` |
| Codex CLI | TOML `mcp_servers` | `~/.codex/config.toml` |
| Gemini CLI | JSON `mcpServers` | `~/.gemini/settings.json` |

Generated output contains the translated MCP section. Merge it with your destination file if that file already has unrelated settings. Same-client conversions preserve unrelated root settings. Comments and formatting can change when parsing and rewriting.

Remote servers need a supported remote connector or stdio bridge in Claude Desktop. Codex uses Streamable HTTP for remote MCP. Verify that a legacy SSE endpoint also supports Streamable HTTP before using it with Codex. The diff identifies permissions and other settings that could not be carried to the destination. Disabled servers are omitted from complete output when the target lacks a supported disabled setting.

## Example workspaces

1. **Full-Stack Dev Stack** contains GitHub, Postgres, Filesystem, and Playwright. It includes a synthetic inline GitHub token to demonstrate the auditor.
2. **Multi-Agent Cursor + Codex Setup** converts a Cursor JSON config with stdio and HTTP servers to Codex TOML.
3. **Minimal Local-First Setup** contains SQLite, Fetch, and Memory.

Examples are editable snippets. Server packages, paths, credentials, and remote endpoints belong to the client environment. The remote example uses a reserved example domain.

## Privacy and security

Parsing, conversion, audit, topology, and scaffolding run entirely in the browser. The app has no backend, account, OAuth, telemetry, or external runtime asset dependencies. MCPAtlas never starts an MCP process or connects to a configured endpoint.

Workspaces, snapshots, and profiles are stored in IndexedDB with automatic localStorage fallback. Browser storage is scoped to the app origin. Backup exports include configuration text, so they may include credentials present in workspaces or saved snapshots. Sanitizing a workspace does not alter earlier snapshots. Clear site data to remove the local database and fallback data.

Secret findings are heuristic. Rotate real credentials that have been disclosed. URL user information and permission risks receive separate findings with remediation guidance.

## Development

```sh
npm run typecheck
npm test
npm run build
```

- `src/lib/mcp-translator.ts` parses, validates, normalizes, and serializes client configurations.
- `src/lib/mcp-auditor.ts` handles static findings, health scoring, and sanitization.
- `src/lib/storage.ts` owns persistence and backup validation.
- `src/Topology.tsx` renders the SVG-backed topology and server inspector.
- `src/lib/scaffold.ts` generates the downloadable server project.
- `src/i18n.ts` contains both interface translations.

Contributions are welcome. Include a minimal configuration fixture when reporting conversion issues and replace any actual credentials with synthetic values. Run the three checks above before submitting a change.

Licensed under the [MIT License](LICENSE).
