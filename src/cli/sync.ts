import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { applyEdits, modify, parseTree } from 'jsonc-parser'
import { audit } from '../lib/mcp-auditor'
import { clients, configRoot, encode, isRecord, parseConfig, translate, type Model } from '../lib/mcp-translator'
import { noteText } from '../i18n'

const targets = {
  cursor: '.cursor/mcp.json',
  vscode: '.vscode/mcp.json',
  codex: '.codex/config.toml',
  claude: 'claude_desktop_config.json',
} as const
type Target = keyof typeof targets
type Config = Record<string, unknown>
interface Snapshot { content: string; mode: number }
interface Change {
  file: string
  label: string
  current: Snapshot | undefined
  contents: string
  notes: string[]
}

const cleanText = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
const entries = (value: unknown): Config => isRecord(value) ? value : {}

async function stat(file: string) {
  try { return await lstat(file) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function snapshot(root: string, file: string): Promise<Snapshot | undefined> {
  let parent = dirname(file)
  while (parent !== root) {
    const info = await stat(parent)
    if (info && !info.isDirectory()) throw new Error('Sync destinations must use real directories, without symbolic links.')
    parent = dirname(parent)
  }
  const info = await stat(file)
  if (!info) return undefined
  if (!info.isFile()) throw new Error('Sync destination must be a regular file, without symbolic links.')
  return { content: await readFile(file, 'utf8'), mode: info.mode & 0o777 }
}

function targetPaths(raw: unknown) {
  if (raw === undefined) return Object.entries(targets) as [Target, string][]
  if (!isRecord(raw) || !Object.keys(raw).length) throw new Error('targets must be a non-empty object mapping client IDs to relative paths.')
  return Object.entries(raw).map(([key, file]) => {
    if (!Object.hasOwn(targets, key) || typeof file !== 'string' || !file.trim() || isAbsolute(file)) {
      throw new Error('targets accept cursor, vscode, codex, or claude with a relative path.')
    }
    return [key as Target, file] as const
  })
}

function validate(model: Model, label: string, allowMissingRoot = false, checkSecrets = true) {
  if (model.issues.length && !(allowMissingRoot && model.issues.every(issue => issue.code === 'root') && !Object.hasOwn(model.raw, configRoot(model)))) {
    const issue = model.issues[0]
    throw new Error(`${label}:${issue.line} has invalid MCP configuration (${issue.code}).`)
  }
  if (!checkSecrets) return
  const credential = audit(model).findings.find(finding => finding.code === 'secret' || finding.code === 'credential-url')
  if (credential) throw new Error(`${label}:${credential.line} contains a possible inline credential. Replace it with an environment reference before syncing.`)
}

function mergedContents(before: string | undefined, client: Target, original: Config, managed: Set<string>, incoming: Config) {
  const root = clients[client].root
  const old = entries(original[root])
  const merged = Object.fromEntries([...Object.entries(old).filter(([name]) => !managed.has(name)), ...Object.entries(incoming)])
  if (before === undefined || client === 'codex') {
    if (before !== undefined && Object.hasOwn(original, root) && isDeepStrictEqual(old, merged)) return before
    const encoded = encode({ ...original, [root]: merged }, client)
    return encoded.endsWith('\n') ? encoded : encoded + '\n'
  }
  let result = before
  const formattingOptions = { insertSpaces: true, tabSize: 2, eol: before.includes('\r\n') ? '\r\n' : '\n' }
  if (!Object.hasOwn(original, root)) return applyEdits(before, modify(before, [root], merged, { formattingOptions }))
  for (const name of managed) {
    if (!Object.hasOwn(incoming, name) && !Object.hasOwn(old, name)) continue
    const value = Object.hasOwn(incoming, name) ? incoming[name] : undefined
    if (Object.hasOwn(old, name) && isDeepStrictEqual(old[name], value)) continue
    result = applyEdits(result, modify(result, [root, name], value, { formattingOptions }))
  }
  return result
}

async function atomicWrite(file: string, content: string, mode = 0o600) {
  const temp = resolve(dirname(file), `.mcpatlas-sync-${randomUUID()}.tmp`)
  try {
    await writeFile(temp, content, { mode, flag: 'wx' })
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
}

async function apply(root: string, plan: Change[]) {
  const pending = plan.filter(change => change.current?.content !== change.contents)
  const applied: Change[] = []
  try {
    for (const change of pending) {
      if (!isDeepStrictEqual(await snapshot(root, change.file), change.current)) throw new Error(`${change.label} changed during sync.`)
      await mkdir(dirname(change.file), { recursive: true })
      await atomicWrite(change.file, change.contents, change.current?.mode)
      applied.push(change)
    }
  } catch (error) {
    let incomplete = false
    for (const change of applied.reverse()) {
      try {
        if ((await snapshot(root, change.file))?.content !== change.contents) throw new Error('Destination changed during rollback.')
        if (change.current) await atomicWrite(change.file, change.current.content, change.current.mode)
        else await rm(change.file)
      } catch { incomplete = true }
    }
    if (incomplete) throw new Error('Sync failed and could not restore every destination. Review the files before retrying.')
    throw error
  }
}

export async function sync(args: string[]) {
  const { values } = parseArgs({ args, options: { from: { type: 'string', default: 'mcpatlas.json' }, 'dry-run': { type: 'boolean' } } })
  if (!values.from.trim()) throw new Error('--from requires a configuration file.')
  const requested = resolve(values.from)
  if (!(await stat(requested))?.isFile()) throw new Error('Sync source must be a regular file, without symbolic links.')
  const root = await realpath(dirname(requested))
  const source = resolve(root, relative(dirname(requested), requested))
  const model = parseConfig(await readFile(source, 'utf8'), 'auto', source)
  validate(model, 'Source')
  const { targets: configuredTargets, ...raw } = model.raw
  const managed = new Set(model.servers.map(server => server.name))
  const used = new Set<string>()
  const plan: Change[] = []
  for (const [client, path] of targetPaths(configuredTargets)) {
    const file = resolve(root, path)
    const relativePath = relative(root, file)
    if (!relativePath || relativePath === '..' || relativePath.startsWith('..' + sep) || isAbsolute(relativePath) || file === source) {
      throw new Error('Sync paths must stay beside or below the source file and cannot overwrite it.')
    }
    const pathKey = process.platform === 'win32' ? file.toLowerCase() : file
    if (used.has(pathKey)) throw new Error('Each target must use a different destination file.')
    used.add(pathKey)
    const label = cleanText(relativePath)
    const current = await snapshot(root, file)
    const destination = current ? parseConfig(current.content, client) : undefined
    if (destination) {
      const jsonObject = client === 'codex' || parseTree(current!.content.replace(/^\uFEFF/, ' '))?.type === 'object'
      validate(destination, label, jsonObject, false)
    }
    const converted = translate({ ...model, raw }, client, undefined, 'environment')
    const target = parseConfig(converted.output, client)
    validate(target, label)
    const contents = mergedContents(current?.content, client, destination?.raw ?? {}, managed, entries(target.raw[clients[client].root]))
    validate(parseConfig(contents, client), label)
    plan.push({ file, label, current, contents, notes: converted.notes.filter(note => !['root', 'toml', 'yaml'].includes(note.code)).map(note =>
      noteText[note.code][0] + (note.server ? ' (' + cleanText(note.server) + ')' : '')) })
  }
  if (!values['dry-run']) await apply(root, plan)
  for (const change of plan) {
    const action = change.current?.content === change.contents ? 'unchanged' : change.current ? 'update' : 'create'
    console.log(`${values['dry-run'] ? '[dry-run] ' : ''}${action} ${change.label}`)
    for (const note of change.notes) console.log(`  ${note}`)
  }
  return 0
}
