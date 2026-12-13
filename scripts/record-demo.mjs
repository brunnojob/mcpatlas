import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../', import.meta.url))
const release = '2.1.0'
const pkg = '@brunnojob/mcpatlas'
const cli = 'npx ' + pkg
const cursorPath = '.cursor/mcp.json'
const oldKey = 'demo-fixture-key'
const envRef = '${env:API_KEY}'
const masterRef = '${API_KEY}'
const pinnedPackage = 'tsx@4.20.6'
const demoSteps = ['1/4 Auditoria de Segurança', '2/4 Live Inspector', '3/4 Sync Multi-IDE', '4/4 Web UI & Generator']
const width = 1120
const height = 640
const work = await mkdtemp(join(tmpdir(), 'mcpatlas-demo-'))
const baseEnv = {
  ...process.env, NO_COLOR: '1', npm_config_update_notifier: 'false',
  npm_config_cache: join(work, 'npm-cache'),
}
const cliEnv = { ...baseEnv, npm_config_offline: 'true' }
function npmCommand(mode, args) {
  if (process.platform !== 'win32') return [mode, args]
  assert.ok(process.env.npm_execpath, 'On Windows, run npm run demo:record.')
  return [process.execPath, [process.env.npm_execpath, ...(mode === 'npx' ? ['exec', '--'] : []), ...args]]
}

function run(mode, args, cwd, expected = 0, env = baseEnv) {
  const [file, params] = npmCommand(mode, args)
  const result = spawnSync(file, params, { cwd, env, encoding: 'utf8', timeout: 120_000 })
  assert.equal(result.status, expected, result.error?.message ?? result.stderr ?? '')
  return result.stdout.trimEnd()
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
const dataUrl = (data, type) => 'data:' + type + ';base64,' + data.toString('base64')
const json = value => JSON.stringify(value, null, 2) + '\n'
const commandLine = text => ({ kind: 'command', text: '$ ' + text })
const outputLine = text => ({ kind: 'output', text })
const scoreOf = text => Number(text.match(/(\d+)\/100/)?.[1])

function auditExcerpt(text) {
  return text.split('\n').filter((line, index) => index === 0 || /^  \d+:/.test(line))
    .map(line => line.replace(/\. (?:Replace|Pin) the .+$/, '')).join('\n')
}

async function loadStage() {
  const files = [
    ['INTER_FONT', 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'font/woff2'],
    ['MONO_FONT', 'node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', 'font/woff2'],
  ]
  let frame = await readFile(join(root, 'scripts/demo-frame.html'), 'utf8')
  for (const [key, file, type] of files) frame = frame.replace(key, dataUrl(await readFile(join(root, file)), type))
  const logo = dataUrl(await readFile(join(root, 'public/atlas.svg')), 'image/svg+xml')
  return { frame, logo }
}

function markup({ step, title, subtitle, lines, side, screen, footer }, logo) {
  const e = escapeHtml
  const sideMarkup = side ? `<aside class="surface"><h2>${e(side.label)}</h2>
    <p class="metric ${side.color}">${e(side.metric)}<small>${e(side.unit ?? '')}</small></p>
    <div class="rule"></div><p class="detail">${e(side.detail)}</p>
    <pre class="code">${e(side.code)}</pre></aside>` : ''
  const content = screen ? `<figure class="surface ui-view"><img src="${screen}" alt="${e(title)}"></figure>` :
    `<section class="surface terminal"><div class="terminal-top"><i></i><i></i><i></i><span>project / terminal</span></div>
    <div class="transcript">${lines.map(line => `<div class="${line.kind}">${e(line.text)}</div>`).join('')}</div></section>${sideMarkup}`
  return `<header><div class="brand"><img src="${logo}" alt=""><strong>MCP<span>Atlas</span></strong><span class="version">v${release}</span></div>
    <span class="step">${e(demoSteps[step - 1])}</span></header>
    <div><h1>${e(title)}</h1><p id="subtitle">${e(subtitle)}</p></div>
    <main class="${side ? 'with-side' : ''}">${content}</main>
    <footer><span>${e(footer)}</span><div class="progress">${demoSteps.map((_, index) => `<span class="${index < step ? 'on' : ''}"></span>`).join('')}</div></footer>`
}

async function startUI(project) {
  const processGroup = process.platform !== 'win32'
  const [file, args] = npmCommand('npx', [pkg, '--no-open', '--port', '0'])
  const child = spawn(file, args, {
    cwd: project, env: cliEnv, stdio: ['ignore', 'pipe', 'inherit'], detached: processGroup,
  })
  const stop = () => {
    if (!child.pid || child.exitCode !== null) return
    if (processGroup) {
      try { process.kill(-child.pid, 'SIGTERM') } catch (error) { if (error.code !== 'ESRCH') throw error }
    } else {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    }
  }
  const lines = createInterface({ input: child.stdout })
  const timer = setTimeout(stop, 20_000)
  try {
    const host = await Promise.race([
      (async () => {
        for await (const line of lines) {
          const url = line.match(/MCPAtlas UI: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1]
          if (url) return url
        }
        throw new Error('The published MCPAtlas CLI did not start its web UI.')
      })(),
      once(child, 'exit').then(() => { throw new Error('MCPAtlas CLI exited before the web UI started.') }),
    ])
    return { host, stop }
  } catch (error) {
    stop()
    throw error
  } finally {
    clearTimeout(timer)
    lines.close()
  }
}

async function captureWeb(browser, host, unsafe, safe) {
  const app = await browser.newPage({ viewport: { width: 1168, height: 480 }, deviceScaleFactor: 1 })
  const errors = []
  app.on('pageerror', error => errors.push(error))
  try {
    await app.goto(host)
    await app.getByText('Saved locally', { exact: true }).waitFor()
    const upload = async content => {
      await app.locator('input[type=file]').first().setInputFiles({
        name: 'mcp.json', mimeType: 'application/json', buffer: Buffer.from(content),
      })
      await app.waitForFunction(value => document.querySelector('textarea[aria-label="Source config"]')?.value === value, content)
      await app.getByRole('combobox', { name: 'Source config', exact: true }).selectOption('cursor')
    }
    await upload(unsafe)
    await app.getByRole('button', { name: 'Security audit', exact: true }).click()
    await app.getByText('Hardcoded secret', { exact: true }).waitFor()
    await app.getByText('Unpinned npx package', { exact: true }).waitFor()
    const audit = await app.screenshot({ animations: 'disabled' })

    await app.getByRole('button', { name: 'Translator', exact: true }).click()
    await upload(safe)
    await app.getByRole('button', { name: 'Show diff', exact: true }).click()
    const converted = await app.getByRole('textbox', { name: 'Converted output' }).inputValue()
    assert.equal(JSON.parse(converted).servers['issue-tracker'].args[1], pinnedPackage)
    await app.locator('.editor-columns').evaluate(editor => {
      window.scrollBy(0, Math.max(0, editor.getBoundingClientRect().top - 190))
    })
    const translator = await app.screenshot({ animations: 'disabled' })

    await app.getByRole('button', { name: 'Server scaffold', exact: true }).click()
    await app.getByRole('combobox', { name: 'Server language', exact: true }).selectOption('python')
    await app.getByRole('button', { name: 'server.py', exact: true }).waitFor()
    const downloadButton = app.getByRole('button', { name: 'Download project', exact: true })
    await downloadButton.scrollIntoViewIfNeeded()
    const [download] = await Promise.all([
      app.waitForEvent('download'),
      downloadButton.click(),
    ])
    const files = unzipSync(await readFile(await download.path()))
    const server = Object.entries(files).find(([name]) => name.endsWith('/server.py'))?.[1]
    assert.ok(server && strFromU8(server).includes('FastMCP'))
    assert.deepEqual(errors, [])
    const scaffold = await app.screenshot({ animations: 'disabled' })
    return [audit, translator, scaffold].map(buffer => dataUrl(buffer, 'image/png'))
  } finally {
    await app.close()
  }
}

async function record(project, framesDirectory) {
  await mkdir(join(project, '.cursor'), { recursive: true })
  await mkdir(join(project, 'fixtures'))
  await copyFile(join(root, 'fixtures/sample-server.js'), join(project, 'fixtures/sample-server.js'))
  await writeFile(join(project, 'package.json'), json({ private: true, type: 'module', dependencies: { [pkg]: release } }))
  run('npm', ['install', '--ignore-scripts', '--no-fund', '--no-audit'], project)
  const execute = (args, status) => run('npx', [pkg, ...args], project, status, cliEnv)
  assert.equal(execute(['--version']), release)

  const configuration = { mcpServers: { 'issue-tracker': { command: 'npx', args: ['-y', 'tsx', 'fixtures/sample-server.js'], env: { API_KEY: oldKey } } } }
  const unsafe = json(configuration)
  const cursor = join(project, cursorPath)
  await writeFile(cursor, unsafe)
  const initial = execute(['check'], 1)
  const fixed = execute(['check', '--fix'])
  const afterFix = JSON.parse(await readFile(cursor, 'utf8'))
  const server = afterFix.mcpServers['issue-tracker']
  assert.equal(server.env.API_KEY, envRef)
  assert.equal(server.args[1], 'tsx')
  assert.equal(scoreOf(initial), 78)
  assert.equal(scoreOf(fixed), 93)
  assert.match(initial, /Hardcoded secret/)
  assert.match(fixed, /Unpinned npx package/)
  server.args[1] = pinnedPackage
  const safe = json(afterFix)
  await writeFile(cursor, safe)
  const pinned = execute(['check'])
  assert.equal(scoreOf(pinned), 100)

  const inspectCommand = 'node fixtures/sample-server.js'
  const inspection = execute(['inspect', inspectCommand])
  const [handshake, inventory, weight] = inspection.split('\n', 3)
  assert.match(handshake, /^MCP handshake: [\d.]+ ms \(stdio,/)
  assert.match(inventory, /Tools: 2 · Resources: 1 · Prompts: 1/)
  const tools = [...inspection.matchAll(/^\{[\s\S]+?^\}$/gm)].map(([block]) => JSON.parse(block))
  assert.deepEqual(tools.map(tool => tool.name), ['search_issues', 'get_issue'])
  const weightNumber = weight.match(/tokens: (\d+)/)?.[1]
  assert.equal(Number(weightNumber), tools.reduce((sum, tool) => sum + tool.estimatedSchemaTokens, 0))

  await writeFile(join(project, 'mcpatlas.json'), json({ mcpServers: { 'issue-tracker': { ...server, env: { API_KEY: masterRef } } } }))
  const synced = execute(['sync'])
  const paths = [cursorPath, '.vscode/mcp.json', '.codex/config.toml', 'claude_desktop_config.json']
  const contents = await Promise.all(paths.map(path => readFile(join(project, path), 'utf8')))
  assert.ok(contents.every(text => !text.includes(oldKey) && text.includes(pinnedPackage)))
  assert.equal(JSON.parse(contents[1]).servers['issue-tracker'].env.API_KEY, envRef)
  assert.match(contents[2], /env_vars\s*=.*API_KEY/)
  assert.equal(JSON.parse(contents[3]).mcpServers['issue-tracker'].env.API_KEY, masterRef)
  const verified = JSON.parse(execute(['check', '--json']))
  assert.ok(verified.files.every(file => file.score === 100))
  assert.equal(verified.scanned, 5)

  let browser
  let ui
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
    ui = await startUI(project)
    const [webAudit, webTranslator, webScaffold] = await captureWeb(browser, ui.host, unsafe, safe)
    const footer = 'CLI e interface reais · API key sintética'
    const frames = [
      {
        duration: 1.4, step: 1, title: 'Encontre a chave exposta', subtitle: 'O arquivo do Cursor tem uma API key em texto claro e um pacote npx sem versão fixa.',
        lines: [commandLine(cli + ' check'), outputLine(auditExcerpt(initial))],
        side: { label: 'Pontuação de segurança', metric: scoreOf(initial), unit: '/ 100', color: 'bad', detail: 'Uma falha crítica e um aviso.', code: 'API_KEY = "' + oldKey + '"\nnpx -y ' + configuration.mcpServers['issue-tracker'].args[1] }, footer,
      },
      {
        duration: 1.5, step: 1, title: 'Substitua a chave por uma referência', subtitle: 'O --fix remove o valor do arquivo. A chave passa a vir do ambiente.',
        lines: [commandLine(cli + ' check --fix'), outputLine(auditExcerpt(fixed))],
        side: { label: 'Pontuação de segurança', metric: scoreOf(fixed), unit: '/ 100', color: 'warning', detail: 'Chave corrigida. O aviso de versão continua ativo.', code: 'API_KEY = "' + server.env.API_KEY + '"' }, footer,
      },
      {
        duration: 1.5, step: 1, title: 'Fixe a versão e chegue a 100/100', subtitle: 'Troque o pacote solto por uma versão exata e rode a auditoria novamente.',
        lines: [commandLine(cli + ' check'), outputLine(pinned)],
        side: { label: 'Pontuação de segurança', metric: scoreOf(pinned), unit: '/ 100', color: 'good', detail: 'A configuração está sem alertas.', code: 'API_KEY = "' + server.env.API_KEY + '"\nnpx -y ' + server.args[1] }, footer,
      },
      {
        duration: 3, step: 2, title: 'Conecte ao servidor MCP ao vivo', subtitle: 'A sessão stdio real revela as ferramentas, os schemas e o peso aproximado no contexto.',
        lines: [commandLine(cli + ' inspect "' + inspectCommand + '"'), outputLine([handshake, inventory,
          weight.split(' (')[0], '', ...tools.map(tool => tool.name + '(' + Object.entries(tool.inputSchema.properties).map(([name, spec]) => name + ': ' + spec.type).join(', ') + ')')].join('\n'))],
        side: { label: 'Schemas das ferramentas', metric: weightNumber, unit: 'tokens', color: 'good', detail: 'Estimativa calculada a partir dos schemas retornados pelo servidor.', code: tools.map(tool => tool.name + ' · ' + tool.estimatedSchemaTokens).join('\n') }, footer,
      },
      {
        duration: 2.6, step: 3, title: 'Sincronize quatro clientes com um comando', subtitle: 'O mesmo mcpatlas.json alimenta Cursor, VS Code, Codex e Claude Desktop.',
        lines: [commandLine(cli + ' sync'), outputLine(synced.split('\n').filter(line => /^(unchanged|update|create) /.test(line)).join('\n'))],
        side: { label: 'Configurações verificadas', metric: paths.length, unit: 'clientes', color: 'good', detail: 'Cursor já estava atualizado. Os outros destinos foram criados.', code: 'JSON · ' + masterRef + '\nTOML · env_vars = ["API_KEY"]' }, footer,
      },
      { duration: 1.6, step: 4, title: 'Veja os alertas no navegador', subtitle: 'O auditor visual mostra a configuração original e a linha de cada problema.', screen: webAudit, footer: cli },
      { duration: 1.6, step: 4, title: 'Compare os formatos lado a lado', subtitle: 'O conversor adapta o JSON limpo do Cursor para o VS Code.', screen: webTranslator, footer: cli },
      { duration: 1.8, step: 4, title: 'Gere um servidor MCP pronto para editar', subtitle: 'Escolha TypeScript ou Python. A interface gera um ZIP com o projeto e o snippet do cliente.', screen: webScaffold, footer: cli },
    ]
    const { frame, logo } = await loadStage()
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const manifest = []
    for (const [index, scene] of frames.entries()) {
      const file = `frame-${index}.png`
      await page.setContent(frame.replace('<div id="frame"></div>', `<div id="frame">${markup(scene, logo)}</div>`))
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ animations: 'disabled', path: join(framesDirectory, file) })
      manifest.push(`file '${file}'\nduration ${scene.duration.toFixed(2)}`)
    }
    manifest.push(`file 'frame-${frames.length - 1}.png'`)
    await writeFile(join(framesDirectory, 'frames.txt'), manifest.join('\n') + '\n')
  } finally {
    ui?.stop()
    await browser?.close()
  }
}

try {
  const project = join(work, 'project')
  const frames = join(work, 'frames')
  await mkdir(project)
  await mkdir(frames)
  await record(project, frames)
  const docs = join(root, 'docs')
  await mkdir(docs, { recursive: true })
  const animated = join(work, 'demo.gif')
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-filter_complex_threads', '1', '-f', 'concat', '-safe', '0',
    '-i', join(frames, 'frames.txt'), '-filter_complex',
    'fps=10,split[frames][colors];[colors]palettegen=max_colors=160[palette];[frames][palette]paletteuse=dither=none:diff_mode=rectangle',
    '-t', '15', '-loop', '0', animated,
  ], { stdio: 'inherit' })
  await copyFile(animated, join(docs, 'demo.gif'))
  console.log('Recorded docs/demo.gif using the published ' + pkg + '@' + release + '.')
} finally {
  await rm(work, { recursive: true, force: true })
}
