import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight, ArrowRight, ArrowUpRight, BookOpen, Braces, ChevronDown, ChevronRight, CircleCheck,
  CodeXml, Database, Download, FileCode2, FileDiff, FolderOpen, GitBranch, Globe2, History as HistoryIcon, Layers3,
  Menu, Network, Plus, ShieldCheck, Sparkles, Terminal, Trash2, Upload, Users, X,
} from 'lucide-react'
import { strToU8, zipSync } from 'fflate'
import type { ChangeEvent } from 'react'
import { ClientSelect, CodeEditor, CopyButton, Empty, FindingItem, Ok, Score, Toast, changes } from './components'
import { dictionary, noteText, type Messages } from './i18n'
import { audit, sanitize, type Finding } from './lib/mcp-auditor'
import { clients, emptyConfig, extension, parseConfig, translate, updateServer, type Client, type Source } from './lib/mcp-translator'
import { examples } from './lib/examples'
import { initialState, loadState, saveState, validateBackup, type State, type Workspace } from './lib/storage'
import { pythonInterpreter, scaffold, validName, type ScaffoldLanguage } from './lib/scaffold'
import { Topology } from './Topology'

type Page = 'translator' | 'audit' | 'topology' | 'scaffold' | 'workspaces' | 'history' | 'profiles'
type Modal = { kind: 'rename'; id: string; title: string } | { kind: 'delete'; id: string; section: 'workspaces' | 'history' | 'profiles' } | { kind: 'import'; state: State }
const workspacePages = [['translator', ArrowLeftRight], ['audit', ShieldCheck], ['topology', Network], ['scaffold', CodeXml]] as const
const libraryPages = [['workspaces', FolderOpen], ['history', HistoryIcon], ['profiles', Users]] as const
const icons = [Layers3, GitBranch, Database]

function download(name: string, file: BlobPart, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([file], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const uid = () => crypto.randomUUID()

export default function App() {
  const [state, setState] = useState(initialState)
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof saveState>>>('indexedDB')
  const [ready, setReady] = useState(false)
  const [page, setPage] = useState<Page>('translator')
  const [diff, setDiff] = useState(false)
  const [, setVisit] = useState(0)
  const [toast, setToast] = useState('')
  const [modal, setModal] = useState<Modal>()
  const [profileName, setProfileName] = useState('')
  const [profileClient, setProfileClient] = useState<Client>('cursor')
  const [mobile, setMobile] = useState(false)
  const sourceFile = useRef<HTMLInputElement>(null)
  const backupFile = useRef<HTMLInputElement>(null)
  const sourceEditor = useRef<HTMLTextAreaElement>(null)
  const jump = useRef<number | null>(null)
  const toastTimer = useRef(0)
  const queue = useRef(Promise.resolve())
  const t = dictionary[state.language]
  const langIndex = state.language === 'en' ? 0 : 1
  const workspace = state.workspaces.find(item => item.id === state.active) ?? state.workspaces[0]
  const model = useMemo(() => parseConfig(workspace.text, workspace.source, workspace.hint), [workspace.text, workspace.source, workspace.hint])
  const report = useMemo(() => audit(model), [model])
  const output = useMemo(() => {
    if (model.issues.length) return { output: '', notes: [] }
    try { return translate(model, workspace.target) } catch { return { output: '', notes: [] } }
  }, [model, workspace.target])
  const delta = useMemo(() => diff && output.output ? changes(workspace.text, output.output) : undefined, [diff, workspace.text, output.output])
  const critical = report.findings.filter(item => item.severity === 'critical').length
  const warningCount = report.findings.length - critical
  const warningLabel = warningCount === 1 ? t.warning : t.warnings
  const canSanitize = report.findings.some(item => item.code === 'secret')
  const activeStorage = !ready ? t.loading : storage === 'indexedDB' ? t.saved : storage === 'localStorage' ? t.fallback : t.memory

  useEffect(() => {
    let current = true
    void loadState().then(result => {
      if (current) { setState(result.state); setStorage(result.mode); setReady(true) }
    })
    return () => { current = false }
  }, [])

  useEffect(() => {
    if (!ready) return
    queue.current = queue.current.then(async () => { setStorage(await saveState(state)) })
  }, [state, ready])

  useEffect(() => { document.documentElement.lang = state.language === 'en' ? 'en' : 'pt-BR' }, [state.language])

  useEffect(() => {
    const editor = sourceEditor.current
    if (page !== 'translator' || jump.current === null || !editor) return
    const line = jump.current
    jump.current = null
    const start = editor.value.split('\n').slice(0, line - 1).reduce((total, value) => total + value.length + 1, 0)
    editor.focus({ preventScroll: true })
    editor.setSelectionRange(start, start + (editor.value.split('\n')[line - 1]?.length ?? 0))
    editor.scrollTop = Math.max(0, (line - 3) * 24)
    editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  })

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setModal(undefined); setMobile(false) } }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])

  function notify(message: string) {
    setToast(message)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3200)
  }
  function navigate(destination: Page) {
    setPage(destination)
    setMobile(false)
    window.scrollTo({ top: 0 })
  }
  function edit(patch: Partial<Workspace>) {
    setState(previous => ({ ...previous, workspaces: previous.workspaces.map(item => item.id === previous.active ? { ...item, ...patch } : item) }))
  }
  function open(id: string) {
    setState(previous => ({ ...previous, active: id }))
    navigate('translator')
  }
  function addWorkspace(value: Workspace) {
    setState(previous => ({ ...previous, active: value.id, workspaces: [...previous.workspaces, value] }))
    navigate('translator')
  }
  function loadExample(example: (typeof examples)[number]) {
    const existing = state.workspaces.find(item => item.id === example.id)
    if (existing?.text === example.text && existing.source === example.client && existing.target === example.target) open(example.id)
    else addWorkspace({ id: existing ? uid() : example.id, title: example.title, text: example.text, source: example.client, target: example.target, hint: '' })
    notify(t.loaded)
  }
  function create() {
    const id = uid()
    addWorkspace({ id, title: t.untitled, text: emptyConfig('cursor'), source: 'auto', target: 'vscode', hint: '' })
    setModal({ kind: 'rename', id, title: '' })
  }
  async function copy(value: string) {
    if (!value) return
    try { await navigator.clipboard.writeText(value); notify(t.copied) }
    catch { notify(t.copyFailed) }
  }
  async function readFile(event: ChangeEvent<HTMLInputElement>, backup: boolean) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    try {
      if (file.size > (backup ? 50 : 5) * 1024 * 1024) throw new Error('File too large')
      const content = await file.text()
      if (backup) setModal({ kind: 'import', state: validateBackup(JSON.parse(content)) })
      else { edit({ text: content, source: 'auto', hint: file.name }); notify(t.loaded) }
    } catch { notify(backup ? t.badBackup : t.readError) }
  }
  function clean(name?: string) {
    try {
      const result = sanitize(model, name)
      if (result.count) { edit({ text: result.output, source: model.client }); notify(t.sanitizationDone) }
    } catch { notify(t.invalidConversion) }
  }
  function changeServer(name: string, env?: Record<string, string>) {
    const value = updateServer(model, name, (row, server) => {
      if (env) return { ...row, env }
      return model.client === 'codex' ? { ...row, enabled: server.disabled } : { ...row, disabled: !server.disabled }
    })
    edit({ text: value, source: model.client })
  }
  function goToFinding(item: Finding) {
    jump.current = item.line
    if (page !== 'translator') navigate('translator')
    else setVisit(previous => previous + 1)
  }
  function record() {
    setState(previous => ({ ...previous, history: [{ ...workspace, id: uid(), date: new Date().toISOString(), score: report.score }, ...previous.history] }))
    notify(t.recorded)
  }
  function submitModal() {
    if (!modal) return
    if (modal.kind === 'rename') {
      const title = modal.title.trim()
      if (!title) return
      setState(previous => ({ ...previous, workspaces: previous.workspaces.map(item => item.id === modal.id ? { ...item, title } : item) }))
    }
    if (modal.kind === 'import') {
      setState(modal.state)
      navigate('translator')
      notify(dictionary[modal.state.language].imported)
    }
    if (modal.kind === 'delete') {
      const { section, id } = modal
      setState(previous => {
        if (section === 'history') return { ...previous, history: previous.history.filter(item => item.id !== id) }
        if (section === 'profiles') return { ...previous, profiles: previous.profiles.filter(item => item.id !== id) }
        const remaining = previous.workspaces.filter(item => item.id !== id)
        const workspaces = remaining.length ? remaining : [{ id: uid(), title: t.untitled, source: 'auto' as const, target: 'vscode' as const, hint: '', text: emptyConfig('cursor') }]
        return { ...previous, workspaces, active: previous.active === id ? workspaces[0].id : previous.active }
      })
    }
    setModal(undefined)
  }

  const subtitle = { translator: t.intro, audit: t.auditIntro, topology: t.topologyIntro, scaffold: t.scaffoldIntro, workspaces: t.workspaceIntro, history: t.historyIntro, profiles: t.profileIntro }
  return <div className="app">
    {mobile && <button className="mobile-scrim" aria-label={t.close} onClick={() => setMobile(false)} />}
    <aside className={`sidebar ${mobile ? 'sidebar-open' : ''}`}>
      <button className="brand" onClick={() => navigate('translator')} aria-label="MCPAtlas">
        <img src={`${import.meta.env.BASE_URL}atlas.svg`} alt="" width="35" height="35" />
        <span>MCP<span>Atlas</span><small>MCP TOOLKIT</small></span>
      </button>
      <nav aria-label={t.workspace}>
        <div className="nav-group"><h2>{t.workspace}</h2>{workspacePages.map(([id, Icon]) => <button key={id} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={17} />{t[id]}</button>)}</div>
        <div className="nav-group"><h2>{t.library}</h2>{libraryPages.map(([id, Icon]) => <button key={id} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={17} />{t[id]}</button>)}</div>
      </nav>
      <div className="sidebar-footer"><div className="privacy"><span className="privacy-icon"><ShieldCheck size={18} /></span><div><strong>{t.local}</strong><small>{t.privacy}</small></div></div><div className="sidebar-version"><span>MCPAtlas</span><span>v2.1.0</span></div></div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumb"><button className="icon-button mobile-menu" onClick={() => setMobile(true)} aria-label={t.menu}><Menu size={19} /></button><button onClick={() => navigate('workspaces')}>{t.workspace}</button><ChevronRight size={13} /><span>{t[page]}</span></div>
        <div className="top-actions">
          <span className="saved-state"><i />{activeStorage}</span>
          <div className="language" aria-label="Language"><Globe2 size={14} /><button className={state.language === 'en' ? 'selected' : ''} aria-pressed={state.language === 'en'} onClick={() => setState(previous => ({ ...previous, language: 'en' }))}>EN</button><button className={state.language === 'pt' ? 'selected' : ''} aria-pressed={state.language === 'pt'} onClick={() => setState(previous => ({ ...previous, language: 'pt' }))}>PT-BR</button></div>
          <details className="backup-menu">
            <summary className="button"><Download size={14} />{t.backup}<ChevronDown size={12} /></summary>
            <div className="backup-popover">
              <button onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); download('mcpatlas-backup.json', JSON.stringify(state, null, 2)) }}><Download size={15} />{t.exportBackup}</button>
              <button onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); backupFile.current?.click() }}><Upload size={15} />{t.importBackup}</button>
              <small>{t.backupNotice}</small>
            </div>
          </details>
        </div>
      </header>

      <main className="main-content">
        <section className="heading">
          <div><div className="page-eyebrow"><span />{page === 'translator' ? t.configuration.toUpperCase() : (libraryPages.some(([id]) => id === page) ? t.library : t.workspace).toUpperCase()}</div>
            <h1>{page === 'translator' ? (state.language === 'en' ? 'MCP Config Translator' : 'Tradutor de configurações MCP') : t[page]}</h1><p>{subtitle[page]}</p></div>
          {page === 'translator' && <button className="button workspace-action" title={workspace.title} onClick={() => navigate('workspaces')}><FolderOpen size={16} /><span>{workspace.title}</span><ChevronDown size={13} /></button>}
          {page === 'workspaces' && <button className="button primary" onClick={create}><Plus size={16} />{t.newWorkspace}</button>}
          {page === 'audit' && <button className="button primary" onClick={record}><HistoryIcon size={15} />{t.record}</button>}
        </section>

        {page === 'translator' && <>
          <div className="translator-grid">
            <section className="panel conversion">
              <div className="conversion-top">
                <div className="conversion-title"><div className="feature-icon mint"><ArrowLeftRight size={18} /></div><div><h2>{t.translator}</h2><p>{t.extensions}</p></div></div>
                <button type="button" className={`button button-small ${diff ? 'button-active' : ''}`} aria-pressed={diff} onClick={() => setDiff(!diff)}><FileDiff size={14} />{diff ? t.hideDiff : t.diff}</button>
              </div>
              <div className="editor-columns">
                <article className="editor-section">
                  <div className="editor-title"><span><FileCode2 size={15} />{t.source}</span><button className="button button-small" onClick={() => sourceFile.current?.click()}><Upload size={13} />{t.upload}</button></div>
                  <div className="client-row"><ClientSelect t={t} value={workspace.source} change={value => edit({ source: value })} automatic label={t.source} />
                    {workspace.source === 'auto' && <span className="detected" title={model.ambiguous ? t.ambiguous : t.detected}>{t.detected}</span>}
                  </div>
                  <CodeEditor value={workspace.text} editorRef={sourceEditor} onChange={text => edit({ text, hint: '' })} label={t.source} invalid={new Set(model.issues.map(item => item.line))} marked={delta?.removed} variant="removed" />
                  <div className="editor-footer"><span><Braces size={13} />{model.client === 'codex' ? 'TOML' : model.client === 'continue' ? 'YAML / JSON' : 'JSON / JSONC'}</span><span>{model.servers.length} {t.servers}</span></div>
                </article>
                <button className="swap-button" aria-label={t.swap} title={t.swap} disabled={!output.output} onClick={() => edit({ source: workspace.target, target: model.client, text: output.output, hint: '' })}><ArrowLeftRight size={16} /></button>
                <article className="editor-section">
                  <div className="editor-title"><span><Terminal size={15} />{t.output}</span><CopyButton value={output.output} copy={copy} t={t} /></div>
                  <div className="client-row"><ClientSelect t={t} value={workspace.target} change={value => edit({ target: value as Client })} label={t.output} /></div>
                  <CodeEditor value={output.output} label={t.output} placeholder={model.issues.length ? t.invalidConversion : t.noOutput} marked={delta?.added} variant="added" />
                  <div className="editor-footer"><span title={t.targetPath}><FolderOpen size={13} />{clients[workspace.target].path}</span><span>{extension(workspace.target).toUpperCase()}</span></div>
                </article>
              </div>
              {diff && output.notes.length > 0 && <div className="diff-notes"><strong>{t.translated}</strong>{output.notes.map((note, index) => <span key={index}>{note.server ? `${note.server} · ` : ''}{noteText[note.code][langIndex]}{note.detail ? ` · ${note.detail}` : ''}</span>)}</div>}
              {!diff && output.notes.some(note => ['desktop', 'sse', 'permissions', 'disabled', 'placeholders', 'fields'].includes(note.code)) && <button className="conversion-notice" onClick={() => setDiff(true)}><CircleCheck size={14} />{t.unsupported}<ChevronRight size={14} /></button>}
            </section>
            <section className="panel audit-panel">
              <div className="audit-header"><strong><ShieldCheck size={18} />{t.security}</strong><span className="live"><i />{t.realTime}</span></div>
              <Score score={report.score} t={t} />
              <div className="audit-counts"><div><strong className="red">{critical}</strong><span>{t.critical}</span></div><div><strong className="amber">{warningCount}</strong><span>{warningLabel}</span></div></div>
              <div className="audit-items">{report.findings.slice(0, 2).map((item, index) => <FindingItem key={index} item={item} lang={state.language} t={t} jump={() => goToFinding(item)} help />)}{!report.findings.length && <Ok t={t} />}</div>
              <div className="audit-actions"><button className="button primary" onClick={() => clean()} disabled={!canSanitize}><Sparkles size={16} />{t.sanitize}</button><button className="text-button" onClick={() => navigate('audit')}>{t.auditDetails}<ArrowRight size={14} /></button></div>
            </section>
          </div>
          <section className="examples">
            <div className="section-heading"><BookOpen size={19} /><div><h2>{t.starters}</h2><p>{t.starterIntro}</p></div></div>
            <div className="example-grid">{examples.map((example, index) => {
              const Icon = icons[index]
              return <button key={example.id} className="panel example-card" onClick={() => loadExample(example)} aria-label={`${t.load}: ${example.title}`}>
                <div className="example-top"><span className={`feature-icon ${['mint', 'purple', 'blue'][index]}`}><Icon size={18} /></span><ArrowUpRight size={17} /></div>
                <strong>{example.title}</strong><p>{example.description[langIndex]}</p><div className="tag-row"><span>{example.tags[0].split(' ')[0]} {t.servers}</span><span className={index === 0 ? 'tag-amber' : ''}>{index === 0 ? t.secretDemo : index === 2 ? t.localStdio : example.tags[1]}</span></div>
              </button>
            })}</div>
          </section>
          <section className="cli-examples">
            <div className="section-heading"><Terminal size={19} /><h2>{t.cliCommands}</h2></div>
            <div className="panel cli-snippets">
              {['npx @brunnojob/mcpatlas', 'npx @brunnojob/mcpatlas check', 'npx @brunnojob/mcpatlas convert mcp.json --to codex'].map(command =>
                <div key={command} className="cli-snippet"><code>{command}</code><CopyButton value={command} copy={copy} t={t} /></div>)}
            </div>
          </section>
        </>}

        {page === 'audit' && <div className="audit-page">
          <section className="panel audit-panel"><div className="audit-header"><strong><ShieldCheck size={18} />{t.security}</strong><span className="live"><i />{t.realTime}</span></div><Score score={report.score} t={t} /><div className="audit-counts"><div><strong className="red">{critical}</strong><span>{t.critical}</span></div><div><strong className="amber">{warningCount}</strong><span>{warningLabel}</span></div></div><div className="audit-actions"><button className="button primary" onClick={() => clean()} disabled={!canSanitize}><Sparkles size={16} />{t.sanitize}</button></div></section>
          <section className="panel standalone findings-page">{report.findings.length ? report.findings.map((item, index) => <FindingItem key={index} item={item} lang={state.language} t={t} full jump={() => goToFinding(item)} />) : <Ok t={t} />}</section>
        </div>}

        {page === 'topology' && <Topology key={workspace.id} model={model} target={workspace.target} findings={report.findings} t={t} change={changeServer} sanitize={clean} notify={notify} copy={name => {
          try { void copy(translate(model, workspace.target, name).output) } catch { notify(t.invalidConversion) }
        }} />}
        {page === 'scaffold' && <Scaffold t={t} client={workspace.target} copy={copy} />}

        {page === 'workspaces' && <section className="panel rows">{state.workspaces.map(item => <div className="list-row" key={item.id}><span className="feature-icon mint"><FolderOpen size={17} /></span><div><strong>{item.title}</strong><small>{item.source === 'auto' ? t.auto : clients[item.source].label} → {clients[item.target].label}</small></div><button className="button button-small" onClick={() => open(item.id)}>{t.open}</button><button className="button button-small" onClick={() => setModal({ kind: 'rename', id: item.id, title: item.title })}>{t.rename}</button><button className="icon-button" aria-label={t.delete} onClick={() => setModal({ kind: 'delete', id: item.id, section: 'workspaces' })}><Trash2 size={16} /></button></div>)}</section>}
        {page === 'history' && <section className="panel rows">{state.history.length ? state.history.map(item => <div className="list-row" key={item.id}><span className="feature-icon blue"><HistoryIcon size={17} /></span><div><strong>{item.title}</strong><small>{new Date(item.date).toLocaleString(state.language === 'en' ? 'en' : 'pt-BR')} · {t.score} {item.score ?? '–'}/100</small></div><button className="button button-small" onClick={() => {
          const { date: _date, score: _score, ...rest } = item
          addWorkspace({ ...rest, id: uid() })
        }}>{t.restore}</button><button className="icon-button" aria-label={t.delete} onClick={() => setModal({ kind: 'delete', id: item.id, section: 'history' })}><Trash2 size={16} /></button></div>) : <Empty>{t.noHistory}</Empty>}</section>}
        {page === 'profiles' && <>
          <form className="panel profile-form" onSubmit={event => {
            event.preventDefault()
            if (!profileName.trim()) return
            setState(previous => ({ ...previous, profiles: [...previous.profiles, { id: uid(), title: profileName.trim(), client: profileClient }] }))
            setProfileName('')
            notify(t.profileSaved)
          }}>
            <label>{t.profileName}<input value={profileName} onChange={event => setProfileName(event.target.value)} required maxLength={80} /></label>
            <ClientSelect value={profileClient} change={value => setProfileClient(value as Client)} t={t} label={t.output} />
            <button className="button primary" type="submit"><Plus size={16} />{t.addProfile}</button>
          </form>
          <section className="panel rows">{state.profiles.length ? state.profiles.map(item => <div className="list-row" key={item.id}><span className="feature-icon purple"><Users size={17} /></span><div><strong>{item.title}</strong><small>{clients[item.client].label}</small></div><button className="button button-small" onClick={() => { edit({ target: item.client }); navigate('translator') }}>{t.useProfile}</button><button className="icon-button" aria-label={t.delete} onClick={() => setModal({ kind: 'delete', id: item.id, section: 'profiles' })}><Trash2 size={16} /></button></div>) : <Empty>{t.noProfiles}</Empty>}</section>
        </>}
      </main>
    </div>
    <input type="file" ref={sourceFile} accept=".json,.jsonc,.toml,.yaml,.yml,application/json" hidden onChange={event => void readFile(event, false)} />
    <input type="file" ref={backupFile} accept=".json,application/json" hidden onChange={event => void readFile(event, true)} />
    {toast && <Toast>{toast}</Toast>}
    {modal && <div className="modal-shade" onClick={() => setModal(undefined)}><form className="panel modal" role="dialog" aria-modal="true" aria-label={modal.kind === 'rename' ? t.rename : modal.kind === 'delete' ? t.delete : t.importBackup} onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); submitModal() }}>
      <button className="icon-button modal-close" type="button" aria-label={t.close} onClick={() => setModal(undefined)}><X size={18} /></button>
      <h2>{modal.kind === 'rename' ? t.rename : modal.kind === 'delete' ? t.delete : t.importBackup}</h2>
      {modal.kind === 'rename' ? <label>{t.workspaceName}<input autoFocus required maxLength={80} value={modal.title} onChange={event => setModal({ ...modal, title: event.target.value })} /></label> : <p>{modal.kind === 'delete' ? t.confirmDelete : t.confirmImport}</p>}
      <div className="modal-actions"><button className="button" type="button" onClick={() => setModal(undefined)}>{t.cancel}</button><button className={`button ${modal.kind === 'delete' ? 'danger' : 'primary'}`} type="submit" autoFocus={modal.kind !== 'rename'}>{modal.kind === 'rename' ? t.save : modal.kind === 'delete' ? t.delete : t.importBackup}</button></div>
    </form></div>}
  </div>
}

function Scaffold({ t, client, copy }: { t: Messages; client: Client; copy: (value: string) => void }) {
  const [name, setName] = useState('my-mcp-server')
  const [tool, setTool] = useState('echo-text')
  const [language, setLanguage] = useState<ScaffoldLanguage>('typescript')
  const [paths, setPaths] = useState({ typescript: '', python: '' })
  const [interpreter, setInterpreter] = useState('')
  const defaultPath = `/absolute/path/${name}/${language === 'python' ? 'server.py' : 'dist/index.js'}`
  const path = paths[language] || defaultPath
  const python = interpreter || pythonInterpreter(path)
  const [selected, setSelected] = useState('src/index.ts')
  const [target, setTarget] = useState<Client>(client)
  const files = useMemo(() => scaffold(name, tool, path, target, language, python), [name, tool, path, target, language, python])
  const configName = `client-config.${extension(target)}`
  const active = selected.startsWith('client-config.') ? configName : Object.hasOwn(files, selected) ? selected : language === 'python' ? 'server.py' : 'src/index.ts'
  const valid = validName(name) && validName(tool)
  return <div className="scaffold-grid">
    <section className="panel scaffold-form"><label>{t.serverName}<input value={name} onChange={event => setName(event.target.value)} /></label><label>{t.toolName}<input value={tool} onChange={event => setTool(event.target.value)} /></label>
      <label>{t.scaffoldLanguage}<select className="scaffold-select" value={language} onChange={event => setLanguage(event.target.value as ScaffoldLanguage)}>
        <option value="typescript">TypeScript (MCP SDK)</option>
        <option value="python">Python (FastMCP)</option>
      </select></label>
      <label>{t.scaffoldPath}<input value={paths[language]} placeholder={defaultPath} onChange={event => setPaths({ ...paths, [language]: event.target.value })} /></label>
      {language === 'python' && <label>{t.scaffoldInterpreter}<input value={interpreter} placeholder={pythonInterpreter(path)} onChange={event => setInterpreter(event.target.value)} /></label>}<ClientSelect t={t} value={target} change={value => setTarget(value as Client)} label={t.targetConfig} />
      {!valid && <p className="red">{t.invalidScaffold}</p>}<p>{language === 'python' ? t.scaffoldPythonHelp : t.scaffoldHelp}</p>
      <button className="button primary" disabled={!valid || !path.trim()} onClick={() => {
        const archive = zipSync(Object.fromEntries(Object.entries(files).map(([key, value]) => [`${name}/${key}`, strToU8(value)])))
        download(`${name}.zip`, new Uint8Array(archive).buffer, 'application/zip')
      }}><Download size={16} />{t.download}</button>
    </section>
    <section className="panel scaffold-preview"><div className="audit-header"><strong><FileCode2 size={16} />{t.scaffoldFiles}</strong><CopyButton t={t} value={files[active] ?? ''} copy={copy} /></div>
      <div className="file-tabs">{Object.keys(files).map(file => <button key={file} className={active === file ? 'active' : ''} onClick={() => setSelected(file)}>{file}</button>)}</div><CodeEditor value={files[active] ?? ''} label={t.scaffoldFiles} />
    </section>
  </div>
}
