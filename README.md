# MCPAtlas

[![npm version](https://img.shields.io/npm/v/%40brunnojob%2Fmcpatlas)](https://www.npmjs.com/package/@brunnojob/mcpatlas)
[![CI](https://github.com/brunnojob/mcpatlas/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/brunnojob/mcpatlas/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![MCPAtlas Demo](docs/demo.gif)

### Como resolver vazamento de tokens e configurar 4 IDEs em 30 segundos

1. Rode `npx @brunnojob/mcpatlas check` para encontrar o segredo e o pacote sem versão fixa. Rode `check --fix` para substituir o segredo por uma referência de ambiente. No Cursor, a referência fica como `${env:API_KEY}`. Fixe a versão do pacote `npx` e rode `check` novamente para chegar a 100/100.
2. Rode `npx @brunnojob/mcpatlas inspect "node fixtures/sample-server.js"` para ver a latência do handshake, as ferramentas expostas e a estimativa de tokens dos schemas.
3. Use a configuração limpa como `mcpatlas.json` e rode `npx @brunnojob/mcpatlas sync`. O comando sincroniza Cursor, VS Code, Codex e Claude Desktop.
4. Abra `npx @brunnojob/mcpatlas` para revisar o auditor visual, comparar formatos e baixar um servidor MCP em TypeScript ou Python.

<details>
<summary>Reproduce the recording</summary>

Use Node.js 22.12 or later and FFmpeg on your path.

```sh
npm ci
npx playwright-core install chromium
npm run demo:record
```

Set `CHROMIUM_PATH` to use an existing Chromium installation. The recorder installs the published MCPAtlas 2.1.0 in a temporary project, uses a synthetic key and the local issue-tracker fixture, then writes `docs/demo.gif`.

</details>

MCPAtlas translates and audits Model Context Protocol (MCP) configurations, maps server topology, and scaffolds stdio servers. The local web interface starts in English and also supports Brazilian Portuguese. The web app and CLI share the parser and auditor and process configuration locally.

## Web interface

With Node.js 22.12 or later, run:

```sh
npm ci
npm run dev
```

Paste or upload a configuration, choose a target client, and review the diff before copying. Use the audit to locate exposed secrets and risky settings. Select a node in the topology to edit its variables, toggle the server, or copy its individual configuration. Workspaces, audit snapshots, and agent profiles live in IndexedDB with localStorage fallback. JSON backups retain configuration text, including any secrets still stored in it.

Under **Server scaffold**, choose TypeScript (MCP SDK) or Python (FastMCP). The browser downloads a ZIP with source, dependencies, a README, and the selected client's config snippet. The Python project requires Python 3.10 or later and includes both `pyproject.toml` and `requirements.txt`.

To deploy the app, run `npm run build` and serve the generated `dist/` directory with any static host. The app needs no backend, account, or OAuth.

## CLI

Install the official scoped package with `npx @brunnojob/mcpatlas`. For changes ahead of the npm release, use `npx --package=git+https://github.com/brunnojob/mcpatlas.git#main mcpatlas`. To package a checkout for local installation, run `npm pack`.

```sh
npx @brunnojob/mcpatlas
npx @brunnojob/mcpatlas ui --no-open --port 4173
npx @brunnojob/mcpatlas check
npx @brunnojob/mcpatlas check .vscode/mcp.json --json
npx @brunnojob/mcpatlas check .cursor/mcp.json --fix
npx @brunnojob/mcpatlas convert .cursor/mcp.json --to codex --out candidate-config.toml
npx @brunnojob/mcpatlas convert .zed/settings.json --to continue
```

- **`ui`** serves the compiled interface on the loopback address and opens the browser by default. The default port is 4173, with automatic fallback if it is busy. Use `--port 0` to ask the OS for a free port.
- **`check [path]`** scans a configuration file or searches a directory for recognized configuration filenames, including `.cursor/mcp.json`, `.vscode/mcp.json`, `claude_desktop_config.json`, `.codex/config.toml`, `mcp.json`, and Continue blocks. It reports scores and source positions without displaying detected secret values. Exit status is 0 with no blocking findings, 1 for critical findings, and 2 for usage or I/O errors. `--fail-on-warning` also makes warnings blocking.
- **`check --json`** prints a machine-readable report, including counts and file findings. A score of `null` means the input could not be scored. **`--fix`** rewrites valid files containing recognized secrets with client-appropriate references and audits the saved result. Rewrites may change formatting or remove comments. Set the referenced values in the client environment or secret store.
- **`convert <file> --to <client>`** writes converted config to stdout and sends compatibility notes to stderr. `--out <file>` writes a new file and protects existing files from overwrite. Merge generated content with any existing destination settings.

| Client | CLI ID | Suggested path |
| --- | --- | --- |
| Claude Desktop | `claude` | `claude_desktop_config.json` |
| Claude Code | `claude-code` | `~/.claude.json` or `.mcp.json` |
| Cursor | `cursor` | `.cursor/mcp.json` |
| VS Code / Copilot | `vscode` | `.vscode/mcp.json` |
| Windsurf | `windsurf` | `~/.codeium/windsurf/mcp_config.json` |
| Cline | `cline` | `cline_mcp_settings.json` |
| Roo Code | `roo` | `.roo/mcp.json` |
| Codex CLI | `codex` | `~/.codex/config.toml` |
| Gemini CLI | `gemini` | `~/.gemini/settings.json` |
| Zed | `zed` | `.zed/settings.json` |
| Continue | `continue` | `.continue/mcpServers/mcp.yaml` |

Shared JSON structures can be ambiguous. Use the source selector in the web interface to override detection. Claude Desktop remote servers require a compatible connector or bridge. Codex expects Streamable HTTP for remote MCP. The diff and CLI notes identify settings that need manual review.

## Live server inspection

```sh
npx @brunnojob/mcpatlas inspect "node dist/server.js"
npx @brunnojob/mcpatlas inspect --url http://localhost:8080/sse --json
npx @brunnojob/mcpatlas inspect "node dist/server.js" --call echo --args '{"text":"hello"}' --json
```

`inspect` initializes the server over stdio, Streamable HTTP, or legacy HTTP/SSE. It reports handshake latency, exposed tools, resources and prompts, and each tool's input schema. The schema estimate counts roughly four UTF-8 bytes per token and warns above 4,000 estimated tokens. `--timeout <ms>` sets the per-request timeout, which defaults to 10 seconds. `--call` runs the named tool and prints its result. Use trusted servers and tools since a call can have side effects.

## Multi-IDE sync

Put a `mcpatlas.json` file at the project root. Use `mcpServers` for the master configuration and add `targets` to customize paths or select a subset of clients.

```json
{
  "mcpServers": {
    "local-tools": {
      "command": "node",
      "args": ["dist/server.js"],
      "env": { "API_TOKEN": "${API_TOKEN}" }
    }
  },
  "targets": {
    "cursor": ".cursor/mcp.json",
    "vscode": ".vscode/mcp.json",
    "codex": ".codex/config.toml",
    "claude": "claude_desktop_config.json"
  }
}
```

```sh
npx @brunnojob/mcpatlas sync --dry-run
npx @brunnojob/mcpatlas sync
npx @brunnojob/mcpatlas sync --from configs/mcpatlas.json
```

Without `targets`, sync uses all four paths shown above. Destinations are relative to the source file. Sync replaces server entries managed by the master and preserves other server entries and settings. It keeps JSONC comments outside edited entries. Updated TOML is reserialized, so formatting and comments can change.

Sync preserves environment references using each client's supported syntax and never reads their values from the environment. Codex uses `env_vars` for matching environment names and dedicated fields for remote authentication references. Review compatibility notes for substitutions a target client may not resolve. Sync validates every destination before writing and refuses recognized inline credentials. A dry run reports changes without creating directories or files.

## GitHub Action

Add this workflow to a project that stores MCP configs in Git. The action scans the caller's checkout with the MCPAtlas CLI. It blocks critical findings and warnings by default. Set `fail-on-warning: 'false'` to block critical findings only.

```yaml
name: MCP security
on: [pull_request]
permissions:
  contents: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: brunnojob/mcpatlas@main
        with:
          path: '.'
          fail-on-warning: 'true'
```

For an existing CI job with Node.js 22, the same audit is available directly through the scoped package.

```yaml
- run: npx --yes @brunnojob/mcpatlas check . --fail-on-warning
```

## Contributing

```sh
npm ci
npm run typecheck
npm test
npm run build
node ./bin/mcpatlas.js check test/fixtures
```

Use synthetic values in fixtures. Findings are heuristic, and sanitizing a file does not rotate previously disclosed credentials or change saved snapshots. The web app, `check`, `convert`, and `sync` process configuration locally. Only `inspect` starts a server process or connects to an endpoint you specify.

[MIT License](LICENSE)
