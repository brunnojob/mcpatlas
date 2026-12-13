# MCPAtlas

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

The commands below use the public npm package. Until it is published, install directly from GitHub with `npx --package=git+https://github.com/brunnojob/mcpatlas.git#main mcpatlas`, or build a checkout with `npm ci && npm run build` and invoke `node ./bin/mcpatlas.js`. To package a checkout for local installation, run `npm pack`.

```sh
npx mcpatlas
npx mcpatlas ui --no-open --port 4173
npx mcpatlas check
npx mcpatlas check .vscode/mcp.json --json
npx mcpatlas check .cursor/mcp.json --fix
npx mcpatlas convert .cursor/mcp.json --to codex --out candidate-config.toml
npx mcpatlas convert .zed/settings.json --to continue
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

## Contributing

```sh
npm ci
npm run typecheck
npm test
npm run build
node ./bin/mcpatlas.js check test/fixtures
```

Use synthetic values in fixtures. Findings are heuristic, and sanitizing a file does not rotate previously disclosed credentials or change saved snapshots. MCPAtlas only inspects configuration and does not execute server commands or connect to configured endpoints.

[MIT License](LICENSE)
