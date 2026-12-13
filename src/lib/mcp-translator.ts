import { findNodeAtLocation, parseTree, printParseErrorCode, type Node, type ParseError } from 'jsonc-parser'
import { parse, stringify } from 'smol-toml'
import { isNode, parseDocument, stringify as stringifyYaml } from 'yaml'

export const clients = {
  claude: { label: 'Claude Desktop', short: 'Claude', path: 'claude_desktop_config.json', root: 'mcpServers' },
  'claude-code': { label: 'Claude Code', short: 'Claude Code', path: '~/.claude.json', root: 'mcpServers' },
  cursor: { label: 'Cursor', short: 'Cursor', path: '.cursor/mcp.json', root: 'mcpServers' },
  vscode: { label: 'VS Code / Copilot', short: 'VS Code', path: '.vscode/mcp.json', root: 'servers' },
  windsurf: { label: 'Windsurf', short: 'Windsurf', path: '~/.codeium/windsurf/mcp_config.json', root: 'mcpServers' },
  cline: { label: 'Cline', short: 'Cline', path: 'cline_mcp_settings.json', root: 'mcpServers' },
  roo: { label: 'Roo Code', short: 'Roo Code', path: '.roo/mcp.json', root: 'mcpServers' },
  codex: { label: 'Codex CLI', short: 'Codex', path: '~/.codex/config.toml', root: 'mcp_servers' },
  zed: { label: 'Zed', short: 'Zed', path: '.zed/settings.json', root: 'context_servers' },
  continue: { label: 'Continue', short: 'Continue', path: '.continue/mcpServers/mcp.yaml', root: 'mcpServers' },
  gemini: { label: 'Gemini CLI', short: 'Gemini', path: '~/.gemini/settings.json', root: 'mcpServers' },
} as const
export type Client = keyof typeof clients
export type Source = Client | 'auto'
export type Transport = 'stdio' | 'http' | 'sse'
type Row = Record<string, unknown>
type Path = (string | number)[]
type IssueCode = 'syntax' | 'root' | 'server' | 'command' | 'url' | 'transport' | 'field'
export interface SchemaIssue { code: IssueCode; path: Path; server?: string; line: number; column: number; detail?: string }
export interface Server {
  name: string
  transport: Transport
  command?: string
  args: string[]
  env: Record<string, string>
  url?: string
  urlField: string
  headers: Record<string, string>
  headersField: string
  disabled: boolean
  permissions: string[]
  permissionField: string
  raw: Row
}
export interface Model {
  client: Client
  ambiguous: boolean
  servers: Server[]
  raw: Row
  issues: SchemaIssue[]
  locate: (path: Path) => { line: number; column: number }
}
export interface Note { code: 'root' | 'toml' | 'yaml' | 'inputs' | 'desktop' | 'sse' | 'permissions' | 'disabled' | 'placeholders' | 'fields'; server?: string; detail?: string }

export const isRecord = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
const owns = (row: Row, key: string) => Object.hasOwn(row, key)
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
const map = (value: unknown): Record<string, string> => Object.fromEntries(isRecord(value) ? Object.entries(value).filter((item): item is [string, string] => typeof item[1] === 'string') : [])
const string = (value: unknown) => typeof value === 'string' ? value : undefined
const disabledField = (client: Client) => ['roo', 'cline', 'windsurf'].includes(client)
const variables = /\$\{\{\s*secrets\.([A-Za-z_][\w.-]*)\s*\}\}|\$\{(?:env:|env\.|input:)?([a-zA-Z_][\w.-]*)\}|\$env:([a-zA-Z_][\w.-]*)|\$([A-Z_][A-Z0-9_]*)\b/g
export const requiredVariables = (server: Server) => Array.from(new Set([
  ...Object.keys(server.env), ...strings(server.raw.env_vars), ...Object.values(map(server.raw.env_http_headers)),
  ...(typeof server.raw.bearer_token_env_var === 'string' ? [server.raw.bearer_token_env_var] : []),
  ...[...Object.values(server.env), ...server.args, ...Object.values(server.headers), server.url ?? ''].flatMap(
    value => Array.from(value.matchAll(variables), match => match[1] ?? match[2] ?? match[3] ?? match[4])),
]))
const roots = ['mcpServers', 'servers', 'mcp_servers', 'context_servers'] as const
export const extension = (client: Client) => client === 'codex' ? 'toml' : client === 'continue' ? 'yaml' : 'json'
export const emptyConfig = (client: Client) => encode({ [clients[client].root]: {} }, client)

export function encode(data: Row, client: Client) {
  if (client === 'codex') return stringify(data as Parameters<typeof stringify>[0])
  if (client === 'continue') {
    const servers = isRecord(data.mcpServers) ? Object.entries(data.mcpServers).map(([name, server]) => ({ name, ...(isRecord(server) ? server : {}) })) : []
    return stringifyYaml({ name: 'MCPAtlas MCP servers', version: '1.0.0', schema: 'v1', ...data, mcpServers: servers })
  }
  return JSON.stringify(data, null, 2)
}

function readNode(node: Node, duplicate: (offset: number) => void): unknown {
  if (node.type === 'array') return (node.children ?? []).map(child => readNode(child, duplicate))
  if (node.type !== 'object') return node.value as unknown
  const entries = new Map<string, unknown>()
  for (const property of node.children ?? []) {
    const [key, value] = property.children ?? []
    if (!key || !value) continue
    const name = String(key.value)
    if (entries.has(name)) duplicate(key.offset)
    entries.set(name, readNode(value, duplicate))
  }
  return Object.fromEntries(entries)
}

function infer(raw: Row, hint: string, toml: boolean, yaml: boolean): [Client, boolean] {
  if (toml || owns(raw, 'mcp_servers')) return ['codex', false]
  if (yaml || Array.isArray(raw.mcpServers)) return ['continue', false]
  if (owns(raw, 'context_servers')) return ['zed', false]
  if (owns(raw, 'servers')) return ['vscode', false]
  const file = hint.toLowerCase().replaceAll('\\', '/')
  if (file.includes('.continue/')) return ['continue', false]
  if (file.includes('.zed/')) return ['zed', false]
  if (file.includes('claude_desktop_config')) return ['claude', false]
  if (file.includes('.claude.json') || file.endsWith('.mcp.json')) return ['claude-code', false]
  if (file.includes('.cursor/')) return ['cursor', false]
  if (file.includes('windsurf') || file.endsWith('mcp_config.json')) return ['windsurf', false]
  if (file.includes('cline')) return ['cline', false]
  if (file.includes('.roo/')) return ['roo', false]
  if (file.includes('gemini')) return ['gemini', false]
  const servers = isRecord(raw.mcpServers) ? Object.values(raw.mcpServers).filter(isRecord) : []
  if (servers.some(row => owns(row, 'httpUrl') || owns(row, 'trust') || owns(row, 'includeTools') || owns(row, 'excludeTools'))) return ['gemini', false]
  if (servers.some(row => owns(row, 'autoApprove') || owns(row, 'transportType') || owns(row, 'alwaysAllow'))) return ['roo', true]
  if (servers.some(row => owns(row, 'type'))) return ['claude-code', true]
  return ['cursor', true]
}

export function parseConfig(text: string, source: Source = 'auto', hint = ''): Model {
  let tree: Node | undefined
  let yamlDoc: ReturnType<typeof parseDocument> | undefined
  const namePositions = new Map<string, number>()
  const errors: ParseError[] = []
  const normalized = text.replace(/^\uFEFF/, ' ')
  const isYaml = /\.ya?ml$/i.test(hint) || (!/^\s*(?:\{|\[|\/\/|\/\*)/.test(normalized) &&
    /^(?:name|version|schema|mcpServers):(?:\s|$)/m.test(normalized))
  const isToml = !isYaml && (/^\s*(?:#|\[)/.test(normalized) && !/^\s*\[\s*(?:[{"\d]|true\b|false\b|null\b|\])/.test(normalized) ||
    (!/^\s*(?:\{|\/\/|\/\*)/.test(normalized) && /^(?:\s*[^\s=]+\s*=|[\s\S]*^\s*\[mcp_servers)/m.test(normalized)) ||
    (/\.toml$/i.test(hint) || source === 'codex') && !/^\s*(?:\{|\/\/|\/\*)/.test(normalized))
  let value: unknown
  let parseFailure: { offset: number; detail: string } | undefined
  try {
    if (isToml) value = parse(normalized)
    else if (isYaml) {
      yamlDoc = parseDocument(normalized, { version: '1.2', uniqueKeys: true })
      if (yamlDoc.errors.length) parseFailure = { offset: yamlDoc.errors[0].pos[0], detail: 'Invalid YAML document' }
      else value = yamlDoc.toJS({ maxAliasCount: 0 }) as unknown
    } else {
      tree = parseTree(normalized, errors, { allowTrailingComma: true, disallowComments: false })
      value = tree && readNode(tree, offset => { parseFailure ??= { offset, detail: 'Duplicate JSON property' } })
    }
  } catch (error) {
    const failure = error as Error & { line?: number; column?: number }
    const lines = normalized.split('\n')
    const offset = lines.slice(0, Math.max(0, (failure.line ?? 1) - 1)).join('\n').length + (failure.line && failure.line > 1 ? 1 : 0) + Math.max(0, (failure.column ?? 1) - 1)
    parseFailure = { offset, detail: failure.message.split('\n')[0] }
  }
  const raw = isRecord(value) ? { ...value } : {}
  const [detected, ambiguous] = infer(raw, hint, isToml, isYaml)
  if (Array.isArray(raw.mcpServers)) {
    const entries: [string, unknown][] = []
    for (const [index, row] of raw.mcpServers.entries()) {
      const name = isRecord(row) ? row.name : undefined
      if (typeof name !== 'string' || !name.trim() || namePositions.has(name)) {
        const node = yamlDoc?.getIn(['mcpServers', index], true)
        const offset = isNode(node) ? node.range?.[0] : tree && findNodeAtLocation(tree, ['mcpServers', index])?.offset
        parseFailure ??= { offset: offset ?? 0, detail: 'Each Continue server must have a unique, non-empty name' }
        continue
      }
      namePositions.set(name, index)
      const { name: _name, ...server } = row as Row
      entries.push([name, server])
    }
    raw.mcpServers = Object.fromEntries(entries)
  }
  const client = source === 'auto' ? detected : source
  const preferredRoot = clients[client].root
  const root = owns(raw, preferredRoot) ? preferredRoot : roots.find(key => owns(raw, key)) ?? preferredRoot
  const position = (offset = 0) => {
    const before = normalized.slice(0, offset).split('\n')
    return { line: before.length, column: before.at(-1)!.length + 1 }
  }
  const locate = (path: Path) => {
    const actual = [...path]
    if (actual[0] === 'mcpServers' && namePositions.has(String(actual[1]))) actual[1] = namePositions.get(String(actual[1]))!
    if (yamlDoc) {
      for (;;) {
        const node = yamlDoc.getIn(actual, true)
        if (isNode(node) || !actual.length) return position(isNode(node) ? node.range?.[0] : 0)
        actual.pop()
      }
    }
    if (tree) {
      for (;;) {
        const node = findNodeAtLocation(tree, actual)
        if (node || !actual.length) return position(node?.offset)
        actual.pop()
      }
    }
    if (isToml) {
      const lines = normalized.split('\n')
      const server = String(path[1] ?? '')
      const table = (line: string) => /^\s*\[/.test(line)
      const start = lines.findIndex(line => {
        if (!table(line)) return false
        try {
          const data = parse(line.trim()) as Row
          const entries = data[root]
          return isRecord(entries) && (server ? owns(entries, server) : true)
        } catch { return false }
      })
      if (start >= 0) {
        for (let index = start + 1; path.length > 2 && index < lines.length; index++) {
          const line = lines[index]
          if (table(line)) {
            if (!line.includes(server) || !line.includes(String(path[2]))) break
            continue
          }
          const key = line.trim().split('=')[0].trim().replace(/^["']|["']$/g, '')
          if (key === String(path.at(-1)) || key === String(path[2])) return { line: index + 1, column: line.length - line.trimStart().length + 1 }
        }
        return { line: start + 1, column: 1 }
      }
    }
    return position()
  }
  const issues: SchemaIssue[] = []
  const add = (code: IssueCode, path: Path, server?: string, detail?: string) => issues.push({ code, path, server, detail, ...locate(path) })
  const result: Model = { client, ambiguous: source === 'auto' && ambiguous, raw, issues, servers: [], locate }
  if (parseFailure) issues.push({ code: 'syntax', path: [], detail: parseFailure.detail, ...position(parseFailure.offset) })
  for (const error of errors) issues.push({ code: 'syntax', path: [], detail: printParseErrorCode(error.error), ...position(error.offset) })
  if (issues.length) return result
  if (!isRecord(value) || !isRecord(raw[root])) {
    add('root', [preferredRoot], undefined, preferredRoot)
    return result
  }
  if (root !== preferredRoot) add('root', [root], undefined, preferredRoot)
  if (client === 'vscode' && owns(raw, 'inputs') && (!Array.isArray(raw.inputs) || raw.inputs.some(input => !isRecord(input) || typeof input.id !== 'string' || !['promptString', 'pickString', 'command'].includes(String(input.type))))) add('field', ['inputs'], undefined, 'inputs')

  for (const [name, row] of Object.entries(raw[root])) {
    const path = [root, name]
    if (!isRecord(row)) {
      add('server', path, name)
      continue
    }
    const urlField = owns(row, 'httpUrl') ? 'httpUrl' : owns(row, 'serverUrl') ? 'serverUrl' : 'url'
    const headersField = owns(row, 'http_headers') ? 'http_headers' : 'headers'
    const permissionField = owns(row, 'autoApprove') ? 'autoApprove' : owns(row, 'alwaysAllow') ? 'alwaysAllow' : owns(row, 'includeTools') ? 'includeTools' : 'enabled_tools'
    const type = row.type ?? row.transportType
    const url = string(row[urlField])
    const command = string(row.command)
    const transport: Transport = type === 'sse' || (type === undefined && ((client === 'gemini' && urlField === 'url') || client === 'cline') && url) ? 'sse'
      : ['http', 'streamable-http', 'streamableHttp'].includes(String(type)) || (type !== 'stdio' && (url !== undefined || urlField !== 'url')) ? 'http' : 'stdio'
    if (type !== undefined && !['stdio', 'http', 'sse', 'streamable-http', 'streamableHttp'].includes(String(type))) add('transport', [...path, owns(row, 'type') ? 'type' : 'transportType'], name)
    if (transport === 'stdio' && !command?.trim()) add('command', [...path, 'command'], name)
    if (transport !== 'stdio') {
      try {
        const parsed = new URL((url ?? '').replace(variables, 'placeholder'))
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol')
      } catch { add('url', [...path, urlField], name) }
    }
    if (command && url) add('transport', [...path, urlField], name)
    for (const field of ['args', 'autoApprove', 'alwaysAllow', 'includeTools', 'excludeTools', 'enabled_tools', 'disabled_tools', 'env_vars']) {
      if (owns(row, field) && (!Array.isArray(row[field]) || strings(row[field]).length !== row[field].length)) add('field', [...path, field], name, field)
    }
    for (const field of ['env', 'headers', 'http_headers', 'env_http_headers']) {
      if (owns(row, field) && (!isRecord(row[field]) || Object.keys(map(row[field])).length !== Object.keys(row[field]).length)) add('field', [...path, field], name, field)
    }
    for (const field of ['disabled', 'enabled', 'trust']) {
      if (owns(row, field) && typeof row[field] !== 'boolean') add('field', [...path, field], name, field)
    }
    result.servers.push({ name, transport, command, args: strings(row.args), env: map(row.env), url, urlField, headers: map(row[headersField]), headersField, disabled: row.disabled === true || row.enabled === false || (client === 'gemini' && isRecord(raw.mcp) && strings(raw.mcp.excluded).includes(name)), permissions: strings(row[permissionField]), permissionField, raw: row })
  }
  return result
}

export function configRoot(model: Model) {
  return (Object.keys(model.raw).find(key => roots.some(root => root === key) && key === clients[model.client].root) ??
    Object.keys(model.raw).find(key => roots.some(root => root === key)) ?? clients[model.client].root)
}

const transferable = new Set(['type', 'transportType', 'command', 'args', 'env', 'url', 'httpUrl', 'serverUrl', 'headers', 'http_headers', 'env_http_headers', 'bearer_token_env_var', 'disabled', 'enabled', 'autoApprove', 'alwaysAllow', 'enabled_tools', 'includeTools', 'disabled_tools', 'disabledTools', 'excludeTools'])

export function translate(model: Model, target: Client, only?: string, references: 'prompt' | 'environment' = 'prompt'): { output: string; notes: Note[] } {
  const notes: Note[] = []
  const sourceRoot = configRoot(model)
  const root = clients[target].root
  const same = model.client === target
  const environment = references === 'environment'
  const inputs = new Map<string, unknown>()
  if (!environment && target === 'vscode' && Array.isArray(model.raw.inputs) && !only) {
    for (const input of model.raw.inputs) if (isRecord(input) && typeof input.id === 'string') inputs.set(input.id, input)
  }
  if (sourceRoot !== root) notes.push({ code: 'root', detail: `${sourceRoot} → ${root}` })
  const needsDisabledConversion = model.servers.some(server => server.disabled && (
    target === 'gemini' ? server.raw.disabled === true : target === 'codex' ? server.raw.disabled === true : !disabledField(target)
  ))
  if (same && !only && !needsDisabledConversion && !environment) {
    const raw = model.raw[sourceRoot]
    if (!isRecord(raw)) return { output: '', notes }
    return { output: encode(model.raw, target), notes }
  }
  if (!same && (model.client === 'codex' || target === 'codex')) notes.push({ code: 'toml' })
  if (!same && (model.client === 'continue' || target === 'continue')) notes.push({ code: 'yaml' })
  const transform = (value: string) => value.replace(variables, (match, secret: string | undefined, named: string | undefined, powershell: string | undefined, plain: string | undefined) => {
    const name = secret ?? named ?? powershell ?? plain ?? ''
    if (target === 'vscode') {
      if (environment) return '${env:' + name + '}'
      const existing = Array.isArray(model.raw.inputs) ? model.raw.inputs.find(input => isRecord(input) && input.id === name) : undefined
      if (!inputs.has(name)) inputs.set(name, existing ?? { id: name, type: 'promptString', description: name, password: true })
      return '${input:' + name + '}'
    }
    if (same && !environment) return match
    if (target === 'continue') return '${{ secrets.' + name + ' }}'
    if (target === 'windsurf') return '${env:' + name + '}'
    if (target === 'cursor') return '${env:' + name + '}'
    return '${' + name + '}'
  })
  const rows = model.servers.filter(server => only === undefined || server.name === only).map(server => {
    const { name, transport, command, args, env, url, headers, disabled, permissions } = server
    if (same) {
      if (only === undefined && server.disabled && !disabledField(target) && target !== 'codex' && target !== 'gemini') notes.push({ code: 'disabled', server: name })
      for (const value of [...args, ...Object.values(env), ...Object.values(headers), url ?? '']) transform(value)
      if (server.raw.disabled === true && (target === 'gemini' || target === 'codex')) {
        const { disabled: _disabled, ...row } = server.raw
        return [name, target === 'codex' ? { ...row, enabled: false } : row] as const
      }
      if (environment && target !== 'codex') {
        const row = { ...server.raw }
        for (const field of ['command', server.urlField]) {
          if (typeof row[field] === 'string') row[field] = transform(row[field])
        }
        if (Array.isArray(row.args)) row.args = args.map(transform)
        for (const field of ['env', server.headersField]) {
          if (isRecord(row[field])) row[field] = Object.fromEntries(Object.entries(map(row[field])).map(([key, value]) => [key, transform(value)]))
        }
        return [name, row] as const
      }
      return [name, server.raw] as const
    }
    const row: Row = {}
    if (['vscode', 'claude-code', 'roo', 'cline', 'continue'].includes(target)) {
      row.type = transport
      if (transport === 'http' && (target === 'roo' || target === 'continue')) row.type = 'streamable-http'
      if (transport === 'http' && target === 'cline') row.type = 'streamableHttp'
    }
    if (transport === 'stdio') {
      if (command !== undefined) row.command = transform(command)
      if (args.length || owns(server.raw, 'args')) row.args = args.map(transform)
      if (Object.keys(env).length || owns(server.raw, 'env')) {
        const entries = Object.entries(env)
        if (target === 'codex') {
          const inherited = entries.filter(([key, value]) => transform(value) === '${' + key + '}').map(([key]) => key)
          if (inherited.length) row.env_vars = inherited
          const explicit = entries.filter(([key]) => !inherited.includes(key)).map(([key, value]) => [key, transform(value)])
          if (explicit.length) row.env = Object.fromEntries(explicit)
        } else row.env = Object.fromEntries(entries.map(([key, value]) => [key, transform(value)]))
      }
      if (model.client === 'codex' && Array.isArray(server.raw.env_vars)) {
        row.env = { ...Object.fromEntries(strings(server.raw.env_vars).map(key => [key, transform('${' + key + '}')])), ...(row.env as Row ?? {}) }
      }
    } else {
      const urlKey = target === 'gemini' && transport === 'http' ? 'httpUrl' : target === 'windsurf' ? 'serverUrl' : 'url'
      if (url !== undefined) row[urlKey] = transform(url)
      const normalizedHeaders = { ...headers, ...Object.fromEntries(Object.entries(map(server.raw.env_http_headers)).map(([key, value]) => [key, '${' + value + '}'])) }
      if (typeof server.raw.bearer_token_env_var === 'string') normalizedHeaders.Authorization = 'Bearer ${' + server.raw.bearer_token_env_var + '}'
      if (Object.keys(normalizedHeaders).length) {
        const staticHeaders: [string, string][] = []
        const envHeaders: [string, string][] = []
        for (const [key, value] of Object.entries(normalizedHeaders)) {
          const replacement = transform(value)
          const pureVariable = /^\$\{([A-Za-z_]\w*)\}$/.exec(replacement)
          const bearer = /^Bearer \$\{([A-Za-z_]\w*)\}$/i.exec(replacement)
          if (target === 'codex' && key.toLowerCase() === 'authorization' && bearer) row.bearer_token_env_var = bearer[1]
          else if (target === 'codex' && pureVariable) envHeaders.push([key, pureVariable[1]])
          else staticHeaders.push([key, replacement])
        }
        if (staticHeaders.length) row[target === 'codex' ? 'http_headers' : 'headers'] = Object.fromEntries(staticHeaders)
        if (envHeaders.length) row.env_http_headers = Object.fromEntries(envHeaders)
      }
      if (target === 'claude') notes.push({ code: 'desktop', server: name })
      if (target === 'codex' && transport === 'sse') notes.push({ code: 'sse', server: name })
    }
    if (disabled) {
      if (target === 'codex') row.enabled = false
      else if (disabledField(target)) row.disabled = true
      else if (target !== 'gemini' && only === undefined) notes.push({ code: 'disabled', server: name })
    }
    if (permissions.length) {
      if (server.permissionField === 'enabled_tools' && target === 'gemini') row.includeTools = permissions
      else if (server.permissionField === 'includeTools' && target === 'codex') row.enabled_tools = permissions
      else if (['autoApprove', 'alwaysAllow'].includes(server.permissionField) && ['cline', 'roo'].includes(target)) row.alwaysAllow = permissions
      else notes.push({ code: 'permissions', server: name })
    }
    const blocked = [...new Set(['disabled_tools', 'disabledTools', 'excludeTools'].flatMap(field => strings(server.raw[field])))]
    if (blocked.length) {
      if (target === 'codex') row.disabled_tools = blocked
      else if (target === 'gemini') row.excludeTools = blocked
      else if (target === 'roo') row.disabledTools = blocked
      else if (!notes.some(note => note.code === 'permissions' && note.server === name)) notes.push({ code: 'permissions', server: name })
    }
    if (['codex', 'claude', 'roo', 'cline', 'zed'].includes(target) && [row.command, row.url, ...strings(row.args), ...Object.values(map(row.env)), ...Object.values(map(row.http_headers)), ...Object.values(map(row.headers))].some(value => typeof value === 'string' && /\$\{/.test(value))) notes.push({ code: 'placeholders', server: name })
    const dropped = Object.keys(server.raw).filter(key => !transferable.has(key) && key !== 'env_vars')
    if (dropped.length) notes.push({ code: 'fields', server: name, detail: dropped.join(', ') })
    return [name, row] as const
  })
  const keep = rows.filter(([name]) => !notes.some(note => note.code === 'disabled' && note.server === name))
  const data: Row = { ...(same && !only ? model.raw : {}), [root]: Object.fromEntries(keep) }
  if (target === 'gemini') {
    const excluded = model.servers.filter(server => server.disabled && (only === undefined || server.name === only)).map(server => server.name)
    if (excluded.length) data.mcp = { ...(isRecord(data.mcp) ? data.mcp : {}), excluded }
  }
  if (inputs.size) {
    data.inputs = [...inputs.values()]
    notes.push({ code: 'inputs' })
  }
  const extra = Object.keys(model.raw).filter(key => key !== sourceRoot && !(key === 'inputs' && target === 'vscode'))
  if (extra.length && !only && !same) notes.push({ code: 'fields', detail: extra.join(', ') })
  return { output: encode(data, target), notes }
}

export function updateServer(model: Model, name: string, update: (row: Row, server: Server) => Row) {
  const root = configRoot(model)
  const servers = model.raw[root]
  const server = model.servers.find(item => item.name === name)
  if (!server || !isRecord(servers)) return encode(model.raw, model.client)
  const updated = update(server.raw, server)
  const next: Row = { ...model.raw, [root]: { ...servers, [name]: updated } }
  if (model.client === 'gemini' && typeof updated.disabled === 'boolean') {
    const { disabled, ...entry } = updated
    const mcp = isRecord(model.raw.mcp) ? model.raw.mcp : {}
    const excluded = strings(mcp.excluded).filter(item => item !== name)
    next.mcp = { ...mcp, excluded: disabled ? [...excluded, name] : excluded }
    next[root] = { ...servers, [name]: entry }
  }
  return encode(next, model.client)
}
