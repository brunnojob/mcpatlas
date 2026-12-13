import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server as HttpServer } from 'node:http'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { inspect } from './cli/inspect'
import { sync } from './cli/sync'
import { findingText, noteText } from './i18n'
import { audit, sanitize, type Finding } from './lib/mcp-auditor'
import { clients, parseConfig, translate, type Client } from './lib/mcp-translator'

const packageRoot = resolve(__dirname, '..')
const excludedDirectories = new Set(['.git', 'node_modules', 'dist', 'cli-dist', '.venv', 'venv', 'coverage'])
const configNames = new Set(['mcp.json', 'mcp.jsonc', '.mcp.json', 'claude_desktop_config.json', 'cline_mcp_settings.json', 'mcp_config.json', 'mcpatlas.json'])
const commandName = 'npx @brunnojob/mcpatlas'
const version = async (): Promise<string> => JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')).version
const usage = `Usage:
  ${commandName} [ui] [--no-open] [--port <port>]
  ${commandName} check [path] [--json] [--fix] [--fail-on-warning]
  ${commandName} convert <file> --to <client> [--out <file>]
  ${commandName} inspect "<command>" [--call <tool> --args '<json>'] [--json]
  ${commandName} inspect --url <http(s)://endpoint> [--timeout <ms>] [--json]
  ${commandName} sync [--from <file>] [--dry-run]

Clients: ${Object.keys(clients).join(', ')}
Check exits: 0 clean or warnings only, 1 policy findings, 2 usage or I/O error.`

const configPath = (file: string) => {
  const path = file.split(sep).join('/').toLowerCase()
  return configNames.has(basename(path)) || path.endsWith('/.codex/config.toml') || path === '.codex/config.toml' ||
    /(?:^|\/)\.continue\/mcpservers\/[^/]+\.(?:yaml|yml|jsonc?)$/.test(path)
}
const displayPath = (file: string) => (relative(process.cwd(), file) || file).split(sep).join('/')
const terminal = (value: string) => value.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')

async function discover(input: string): Promise<string[]> {
  const path = resolve(input)
  const stats = await lstat(path)
  if (stats.isFile()) return [path]
  if (!stats.isDirectory()) throw new Error('Expected a regular file or directory.')
  const files: string[] = []
  const directories = [path]
  while (directories.length) {
    const directory = directories.pop()!
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name)
      if (entry.isDirectory() && !excludedDirectories.has(entry.name)) directories.push(file)
      else if (entry.isFile() && configPath(file)) files.push(file)
    }
  }
  return files.sort()
}

async function replaceConfig(file: string, before: string, after: string) {
  const stats = await lstat(file)
  if (!stats.isFile() || await readFile(file, 'utf8') !== before) throw new Error('The file changed during the audit.')
  const temporary = join(dirname(file), `.mcpatlas-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, after, { flag: 'wx', mode: stats.mode & 0o777 })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

function describe(finding: Finding) {
  const [title, , suggestion] = findingText[finding.code]
  const { code, severity, server, field, line, column } = finding
  return { code, severity, server, field, line, column, title, suggestion }
}

async function check(args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: {
      json: { type: 'boolean' }, fix: { type: 'boolean' }, 'fail-on-warning': { type: 'boolean' },
    },
  })
  if (positionals.length > 1) throw new Error(`Usage: ${commandName} check [path]`)
  const files = await discover(positionals[0] ?? '.')
  const reports = []
  for (const file of files) {
    const original = await readFile(file, 'utf8')
    let model = parseConfig(original, 'auto', file)
    let fixed = 0
    if (values.fix && !model.issues.length) {
      const sanitized = sanitize(model, undefined, [], 'environment')
      if (sanitized.count) {
        const sanitizedModel = parseConfig(sanitized.output, model.client, file)
        if (sanitizedModel.issues.length) throw new Error('The sanitized configuration failed validation.')
        await replaceConfig(file, original, sanitized.output)
        model = sanitizedModel
        fixed = sanitized.count
      }
    }
    const { score, findings } = audit(model)
    reports.push({ path: displayPath(file), client: model.client, score, fixed, findings: findings.map(describe) })
  }
  const critical = reports.reduce((sum, report) => sum + report.findings.filter(finding => finding.severity === 'critical').length, 0)
  const warnings = reports.reduce((sum, report) => sum + report.findings.filter(finding => finding.severity === 'warning').length, 0)
  const ok = critical === 0 && (!values['fail-on-warning'] || warnings === 0)
  if (values.json) console.log(JSON.stringify({ ok, scanned: reports.length, critical, warnings, files: reports }, null, 2))
  else {
    for (const report of reports) {
      console.log(`${terminal(report.path)} [${report.client}]: ${report.score === null ? 'unscored' : report.score + '/100'}${report.fixed ? ` (${report.fixed} secret references written)` : ''}`)
      for (const finding of report.findings) {
        console.log(`  ${finding.line}:${finding.column} ${finding.severity} ${finding.title}${finding.server ? ` [${terminal(finding.server)}]` : ''}. ${finding.suggestion}`)
      }
    }
    console.log(`Scanned ${reports.length} file(s). ${critical} critical, ${warnings} warning(s).`)
  }
  return ok ? 0 : 1
}

async function convert(args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: { to: { type: 'string' }, out: { type: 'string' } },
  })
  const target = values.to
  if (positionals.length !== 1 || !target || !Object.hasOwn(clients, target)) {
    throw new Error(`Usage: ${commandName} convert <file> --to <client> [--out <file>]`)
  }
  const input = resolve(positionals[0])
  const model = parseConfig(await readFile(input, 'utf8'), 'auto', input)
  if (model.issues.length) {
    for (const issue of model.issues) console.error(`${terminal(displayPath(input))}:${issue.line}:${issue.column} ${findingText[issue.code][0]}`)
    return 1
  }
  const { output, notes } = translate(model, target as Client)
  const content = output.endsWith('\n') ? output : output + '\n'
  if (values.out !== undefined) {
    if (!values.out || resolve(values.out) === input) throw new Error('Choose an output path different from the source.')
    await writeFile(values.out, content, { flag: 'wx' })
  } else process.stdout.write(content)
  for (const note of notes) console.error(`${noteText[note.code][0]}${note.server ? ': ' + terminal(note.server) : ''}${note.detail ? ' (' + terminal(note.detail) + ')' : ''}`)
  return 0
}

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.json': 'application/json',
}

async function staticServer(directory: string) {
  const root = await realpath(directory)
  await lstat(join(root, 'index.html'))
  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cache-Control', 'no-cache')
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname)
      const path = await realpath(resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname)))
      const fromRoot = relative(root, path)
      if (fromRoot === '..' || fromRoot.startsWith('..' + sep) || isAbsolute(fromRoot)) {
        response.writeHead(404).end()
        return
      }
      const bytes = await readFile(path)
      response.writeHead(200, { 'Content-Type': mimeTypes[extname(path)] ?? 'application/octet-stream', 'Content-Length': bytes.length })
        .end(request.method === 'HEAD' ? undefined : bytes)
    } catch {
      response.writeHead(404).end()
    }
  })
}

function listen(server: HttpServer, port: number) {
  return new Promise<void>((accept, reject) => {
    const failed = (error: Error) => { server.off('listening', ready); reject(error) }
    const ready = () => { server.off('error', failed); accept() }
    server.once('error', failed)
    server.once('listening', ready)
    server.listen(port, '127.0.0.1')
  })
}

function openBrowser(url: string) {
  const [command, ...args] = process.platform === 'darwin' ? ['open', url]
    : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : ['xdg-open', url]
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  const manual = () => console.error(`Open ${url} in your browser.`)
  child.on('error', manual)
  child.on('exit', code => { if (code !== 0) manual() })
  child.unref()
}

async function ui(args: string[]) {
  const { values } = parseArgs({ args, options: { 'no-open': { type: 'boolean' }, port: { type: 'string' } } })
  let port = values.port === undefined ? 4173 : Number(values.port)
  if (values.port !== undefined && (!/^\d+$/.test(values.port) || !Number.isInteger(port) || port < 0 || port > 65535)) {
    throw new Error('--port must be an integer between 0 and 65535.')
  }
  const server = await staticServer(join(packageRoot, 'dist'))
  for (;;) {
    try {
      await listen(server, port)
      break
    } catch (error) {
      if (values.port !== undefined || (error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || port === 0) throw error
      port = port < 4183 ? port + 1 : 0
    }
  }
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('The UI server did not acquire a TCP port.')
  const url = `http://127.0.0.1:${address.port}/`
  console.log(`MCPAtlas UI: ${url}`)
  if (!values['no-open']) openBrowser(url)
  return 0
}

export async function main(args: string[]) {
  if (args.includes('--help') || args.includes('-h')) { console.log(usage); return 0 }
  if (args[0] === '--version' || args[0] === '-v') {
    console.log(await version())
    return 0
  }
  const [command, ...rest] = args
  try {
    if (command === 'check') return await check(rest)
    if (command === 'convert') return await convert(rest)
    if (command === 'inspect') return await inspect(rest, await version())
    if (command === 'sync') return await sync(rest)
    if (command === 'ui' || command === undefined || command.startsWith('--')) return await ui(command === 'ui' ? rest : args)
    throw new Error(`Unknown command: ${command}\n${usage}`)
  } catch (error) {
    const failure = error as NodeJS.ErrnoException
    console.error(`MCPAtlas: ${terminal(failure.message)}`)
    return 2
  }
}
