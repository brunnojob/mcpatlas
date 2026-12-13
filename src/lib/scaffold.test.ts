import { expect, it } from 'vitest'
import { parse } from 'smol-toml'
import { parseConfig } from './mcp-translator'
import { pythonInterpreter, scaffold } from './scaffold'

it('generates a FastMCP project with matching dependencies and an executable Codex snippet', () => {
  const files = scaffold('echo-server', 'echo-text', '/srv/my project/server.py', 'codex', 'python')
  expect(files['server.py']).toContain('from mcp.server.fastmcp import FastMCP')
  expect(files['server.py']).toContain('@server.tool(name="echo-text")')
  expect(files['server.py']).toContain('server.run(transport="stdio")')
  expect(parse(files['pyproject.toml'])).toMatchObject({ project: { name: 'echo-server', dependencies: [files['requirements.txt'].trim()] } })
  expect(files['README.md']).toContain('python3 -m venv .venv')
  expect(parseConfig(files['client-config.toml']).servers[0]).toMatchObject({
    command: '/srv/my project/.venv/bin/python', args: ['/srv/my project/server.py'],
  })
})

it('supports Windows and a custom Python interpreter', () => {
  const path = 'C:\\My MCP\\server.py'
  expect(pythonInterpreter(path)).toBe('C:\\My MCP\\.venv\\Scripts\\python.exe')
  const files = scaffold('mcp-server', 'echo-text', path, 'continue', 'python', 'C:\\Python312\\python.exe')
  expect(parseConfig(files['client-config.yaml']).servers[0]).toMatchObject({ args: [path], command: 'C:\\Python312\\python.exe' })
})

it('keeps TypeScript as the default and rejects unsafe filenames', () => {
  expect(scaffold('mcp-server', 'echo', '/tmp/dist/index.js', 'zed')['src/index.ts']).toContain('@modelcontextprotocol/sdk')
  expect(scaffold('../unsafe', 'echo', '/tmp/server.py', 'cursor', 'python')).toEqual({})
})
