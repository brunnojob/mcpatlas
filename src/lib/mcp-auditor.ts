import { configRoot, encode, type Model, type Server } from './mcp-translator'

export type Severity = 'critical' | 'warning'
export type AuditCode = 'secret' | 'unpinned' | 'relative' | 'permissions' | 'http' | 'shell' | 'syntax' | 'root' | 'server' | 'command' | 'url' | 'transport' | 'field' | 'credential-url'
export interface Finding {
  code: AuditCode
  severity: Severity
  server?: string
  field?: string
  line: number
  column: number
  detail?: string
}
interface Secret {
  field: string
  key: string | number
  value: string
  start: number
  end: number
  name: string
}
const patterns = /(?:sk-(?:proj-|ant-)?[a-z\d_-]{12,}|gh[pousr]_[a-z\d]{16,}|github_pat_[a-z\d_]{16,}|xox[baprs]-[a-z\d-]{12,}|AIza[a-z\d_-]{30,}|AKIA[A-Z0-9]{16}|eyJ[a-z\d_-]+\.[a-z\d_-]+\.[a-z\d_-]+)/gi
const credential = /(?:pass(?:word|wd|phrase)?|secret|token|credential|(?:api|private|access)[_-]?key|authorization|cookie|auth[_-]?key)/i
const placeholder = /^(?:\$\{\{\s*secrets\.[\w.-]+\s*\}\}|\$\{[^}]+\}|\$[A-Z_][\w]*|\$env:[\w]+|<[^>]+>|\*{3,}|\[redacted\])$/i
const explicitPlaceholder = /^(?:(?:your|example|replace[_ -]?me|placeholder|dummy|changeme|redacted)(?:[_ -].*)?)$/i

function namesFor(value: string, fallback: string) {
  if (/^gh[pousr]_|^github_pat_/i.test(value)) return 'GITHUB_TOKEN'
  if (/^sk-ant-/i.test(value)) return 'ANTHROPIC_API_KEY'
  if (/^sk-/i.test(value)) return 'OPENAI_API_KEY'
  if (/^xox/i.test(value)) return 'SLACK_TOKEN'
  if (/^AIza/.test(value)) return 'GOOGLE_API_KEY'
  return fallback
}

function secrets(server: Server): Secret[] {
  const found: Secret[] = []
  const check = (field: string, key: string | number, value: string, sensitive: boolean, fallback: string, offset = 0) => {
    const body = value.slice(offset)
    const bearer = /^Bearer\s+/i.exec(body)?.[0].length ?? 0
    const candidate = body.slice(bearer)
    if (!candidate.trim() || placeholder.test(candidate.trim()) || explicitPlaceholder.test(candidate.trim())) return
    const variableName = fallback.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
    if (sensitive || bearer) {
      found.push({ field, key, value, start: offset + bearer, end: value.length, name: namesFor(candidate, variableName || 'MCP_SECRET') })
      return
    }
    for (const match of candidate.matchAll(patterns)) {
      const start = offset + bearer + (match.index ?? 0)
      found.push({ field, key, value, start, end: start + match[0].length, name: namesFor(match[0], variableName || 'MCP_SECRET') })
    }
  }
  for (const [key, value] of Object.entries(server.env)) check('env', key, value, credential.test(key), key)
  for (const [key, value] of Object.entries(server.headers)) check(server.headersField, key, value, credential.test(key), key === 'Authorization' ? 'AUTH_TOKEN' : key)
  server.args.forEach((value, index) => {
    const assignment = /^(-{1,2}[\w-]+|[A-Za-z_][\w]*)=/.exec(value)
    const previous = server.args[index - 1] ?? ''
    const sensitive = assignment ? credential.test(assignment[1]) : /^--?[\w-]+$/.test(previous) && credential.test(previous) && !value.startsWith('--')
    check('args', index, value, sensitive, assignment?.[1] ?? (sensitive ? previous : server.name + '_TOKEN'), assignment?.[0].length ?? 0)
  })
  return found
}

export function audit(model: Model): { score: number | null; findings: Finding[] } {
  const findings: Finding[] = model.issues.map(issue => ({ ...issue, severity: 'critical', field: issue.path.slice(2).join('.') || issue.path.join('.') }))
  const root = configRoot(model)
  for (const server of model.servers) {
    const add = (code: AuditCode, severity: Severity, field: string, key?: string | number) => findings.push({
      code, severity, server: server.name, field: key === undefined ? field : `${field}.${key}`,
      ...model.locate(key === undefined ? [root, server.name, field] : [root, server.name, field, key]),
    })
    for (const item of secrets(server)) add('secret', 'critical', item.field, item.key)
    const command = server.command ?? ''
    const commandName = command.split(/[/\\]/).at(-1)?.toLowerCase().replace(/\.(?:exe|cmd)$/, '')
    if (commandName === 'npx' && server.args.some(argument => ['-y', '--yes', '--yes=true'].includes(argument))) {
      const packageName = server.args.find(argument => /^--package=/.test(argument))?.slice(10) ??
        (server.args.includes('--package') ? server.args[server.args.indexOf('--package') + 1] : undefined) ??
        server.args.find(argument => !argument.startsWith('-'))
      if (!packageName || !/@\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(packageName)) add('unpinned', 'warning', 'args')
    }
    if (/^(?:\.\.?[/\\]|(?:[^/\\:]+[/\\]))/.test(command) || server.args.some(argument => /^\.\.[/\\]/.test(argument))) add('relative', 'warning', 'command')
    if (/[;&|<>\n`]|\$\(/.test(command) || (['sh', 'bash', 'zsh', 'cmd', 'powershell', 'pwsh'].includes(commandName ?? '') && server.args.some(argument => ['-c', '/c', '-command', '-encodedcommand'].includes(argument.toLowerCase())))) add('shell', 'warning', 'command')
    if (server.args.some(argument => /^--(?:allow-all|allow-all-permissions|privileged|no-sandbox|dangerously-skip-permissions)(?:=true)?$/.test(argument))) add('permissions', 'warning', 'args')
    if (['autoApprove', 'alwaysAllow'].some(field => Array.isArray(server.raw[field]) && server.raw[field].includes('*'))) add('permissions', 'warning', server.permissionField)
    if (server.raw.trust === true) add('permissions', 'warning', 'trust')
    if (server.url) {
      try {
        const url = new URL(server.url)
        const loopback = /^(localhost\.?|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname)
        if (url.protocol === 'http:' && !loopback) add('http', 'warning', server.urlField)
        if (url.username || url.password || Array.from(url.searchParams).some(([key, value]) =>
          value && credential.test(key) && !placeholder.test(value) && !explicitPlaceholder.test(value))) {
          add('credential-url', 'critical', server.urlField)
        }
      } catch {
        if (/^http:\/\//i.test(server.url)) add('http', 'warning', server.urlField)
      }
    }
  }
  const deduped = [...new Map(findings.map(item => [JSON.stringify([item.code, item.server, item.field, item.line, item.column]), item])).values()]
  const ranked = deduped.sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical') || a.line - b.line)
  const score = ranked.reduce((total, item) => total - (item.severity === 'critical' ? 15 : 7), 100)
  return { score: model.issues.some(issue => issue.code === 'syntax' || issue.code === 'root') ? null : Math.max(0, score), findings: ranked }
}

export function sanitize(model: Model, only?: string, reserved: string[] = [], strategy: 'prompt' | 'environment' = 'prompt'): { output: string; count: number } {
  const root = configRoot(model)
  const input = model.raw[root]
  if (!input || typeof input !== 'object') return { output: '', count: 0 }
  const rows = { ...input } as Record<string, unknown>
  const inputs = Array.isArray(model.raw.inputs) ? [...model.raw.inputs] : []
  const names = new Set<string>([...reserved, ...inputs.flatMap(item => typeof item?.id === 'string' ? [item.id] : [])])
  const assigned = new Map<string, string>()
  const usesPrompt = model.client === 'vscode' && strategy === 'prompt'
  const marker = (name: string) => usesPrompt ? '${input:' + name.toLowerCase() + '}' : ['cursor', 'windsurf', 'vscode'].includes(model.client) ? '${env:' + name + '}' : model.client === 'continue' ? '${{ secrets.' + name + ' }}' : '${' + name + '}'
  let count = 0
  for (const server of model.servers) {
    if (only !== undefined && server.name !== only) continue
    const items = secrets(server)
    if (!items.length) continue
    const row = structuredClone(server.raw)
    const byField = new Map<string, Secret[]>()
    for (const item of items) {
      const key = JSON.stringify([item.field, item.key])
      const group = byField.get(key) ?? []
      group.push(item)
      byField.set(key, group)
    }
    for (const edits of byField.values()) {
      const first = edits[0]
      let updated = first.value
      for (const item of edits.sort((a, b) => b.start - a.start)) {
        const literal = item.value.slice(item.start, item.end)
        if (model.client === 'codex' && item.field === 'env' && item.start === 0 && item.end === item.value.length) {
          updated = marker(String(item.key))
          count++
          continue
        }
        let name = assigned.get(literal)
        if (!name) {
          name = usesPrompt ? item.name.toLowerCase() : item.name
          const base = name
          let suffix = 2
          while (names.has(name)) name = `${base}_${suffix++}`
          names.add(name)
          assigned.set(literal, name)
          if (usesPrompt) inputs.push({ id: name, type: 'promptString', description: item.name, password: true })
        }
        updated = updated.slice(0, item.start) + marker(name) + updated.slice(item.end)
        count++
      }
      if (model.client === 'codex' && first.field === 'http_headers') {
        const variable = /^\$\{([A-Za-z_]\w*)\}$/.exec(updated)
        const bearer = /^Bearer \$\{([A-Za-z_]\w*)\}$/i.exec(updated)
        if (bearer && String(first.key).toLowerCase() === 'authorization') {
          row.bearer_token_env_var = bearer[1]
          delete (row.http_headers as Record<string, string>)[first.key]
          continue
        }
        if (variable) {
          row.env_http_headers = { ...(row.env_http_headers as object), [first.key]: variable[1] }
          delete (row.http_headers as Record<string, string>)[first.key]
          continue
        }
      }
      if (model.client === 'codex' && first.field === 'env' && updated === '${' + first.key + '}') {
        row.env_vars = [...new Set([...(Array.isArray(row.env_vars) ? row.env_vars : []), first.key])]
        delete (row.env as Record<string, string>)[first.key]
        continue
      }
      const field = row[first.field] as Record<string | number, string>
      field[first.key] = updated
    }
    rows[server.name] = row
  }
  const data = { ...model.raw, [root]: rows, ...(inputs.length && model.client === 'vscode' ? { inputs } : {}) }
  return { output: encode(data, model.client), count }
}
