import { useState } from 'react'
import { Box, Cpu, Network, Server as ServerIcon, ShieldCheck, Sparkles } from 'lucide-react'
import { clients, requiredVariables, type Client, type Model, type Server } from './lib/mcp-translator'
import type { Finding } from './lib/mcp-auditor'
import { CopyButton, Empty } from './components'
import type { Messages } from './i18n'

const status = (server: Server, findings: Finding[], t: Messages) => {
  if (findings.some(item => ['secret', 'credential-url'].includes(item.code))) return ['red', t.secretExposed]
  if (findings.length) return ['amber', t.warning]
  return ['green', t.safe]
}

export function Topology({ model, target, findings, t, change, sanitize, copy, notify }: {
  model: Model; target: Client; findings: Finding[]; t: Messages;
  change: (name: string, env?: Record<string, string>) => void;
  sanitize: (name: string) => void; copy: (name: string) => void; notify: (message: string) => void
}) {
  const [selection, setSelection] = useState('')
  const active = model.servers.find(server => server.name === selection)
  const height = Math.max(330, model.servers.length * 112 + 40)
  const steps = model.servers.map((_, index) => height / 2 + (index - (model.servers.length - 1) / 2) * 112)
  if (!model.servers.length) return <section className="panel standalone"><Empty>{t.noServers}</Empty></section>
  return <div className="topology-layout">
    <section className="panel map-panel" aria-label={t.topology}>
      <div className="map-surface" style={{ minHeight: height }}>
        <svg className="connections" viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" aria-hidden="true">
          {steps.map((y, index) => <path key={model.servers[index].name} d={`M 350 ${height / 2} C 472 ${height / 2}, 450 ${y}, 575 ${y}`} className={model.servers[index].name === selection ? 'selected-connection' : ''} />)}
        </svg>
        <div className="agent-node"><span className="feature-icon mint"><Cpu size={20} /></span><strong>{clients[target].short}</strong><small>{t.profiles}</small></div>
        <div className="server-nodes">
          {model.servers.map(server => {
            const [color, text] = status(server, findings.filter(item => item.server === server.name), t)
            const vars = requiredVariables(server)
            return <button key={server.name} className={`server-node ${server.name === selection ? 'selected' : ''}`} onClick={() => setSelection(server.name)} aria-pressed={server.name === selection}>
              <div className="node-heading"><ServerIcon size={15} /><strong>{server.name || '—'}</strong><span className="transport">{server.transport.toUpperCase()}</span></div>
              <div className="node-meta"><span className={color}><i />{text}</span>{server.disabled && <span>{t.disabled}</span>}</div>
              <small title={vars.join(', ')}>{vars.length} ENV · {server.permissions.length} {t.tools.toLowerCase()}</small>
            </button>
          })}
        </div>
      </div>
    </section>
    <section className="panel inspector">
      <div className="audit-header"><strong><Network size={17} />{t.inspector}</strong></div>
      {active ? <Inspector key={JSON.stringify([active.name, active.env])} server={active} findings={findings.filter(item => item.server === active.name)} t={t} change={change} sanitize={sanitize} copy={copy} notify={notify} /> : <Empty>{t.selectNode}</Empty>}
    </section>
  </div>
}

function Inspector({ server, findings, t, change, sanitize, copy, notify }: {
  server: Server; findings: Finding[]; t: Messages; change: (name: string, env?: Record<string, string>) => void;
  sanitize: (name: string) => void; copy: (name: string) => void; notify: (message: string) => void
}) {
  const [env, setEnv] = useState(Object.entries(server.env).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n'))
  const [color, security] = status(server, findings, t)
  const variables = requiredVariables(server)
  const disabledList = [server.raw.disabled_tools, server.raw.excludeTools].flatMap(value => Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])
  const tools = [...new Set([...server.permissions, ...disabledList.map(tool => '− ' + tool), ...(server.raw.trust === true ? ['trust: true'] : [])])]
  function save() {
    const result = new Map<string, string>()
    for (const line of env.split('\n').filter(line => line.trim())) {
      const match = /^([A-Za-z_][A-Za-z_0-9]*)=(.*)$/.exec(line.trimStart())
      if (!match || result.has(match[1])) { notify(t.invalidEnv); return }
      let value = match[2]
      if (value.startsWith('"')) {
        try {
          const decoded: unknown = JSON.parse(value)
          if (typeof decoded !== 'string') throw new Error()
          value = decoded
        } catch { notify(t.invalidEnv); return }
      }
      result.set(match[1], value)
    }
    change(server.name, Object.fromEntries(result))
    notify(t.envSaved)
  }
  return <div className="inspector-body">
    <div className="inspector-title"><Box size={18} /><strong>{server.name}</strong><span className="transport">{server.transport.toUpperCase()}</span></div>
    <div className="node-meta"><span className={color}><i />{security}</span><span>{server.disabled ? t.disabled : t.enabled}</span></div>
    <div className="inspector-field"><label htmlFor="node-env">{t.env}</label><textarea id="node-env" value={env} spellCheck={false} onChange={event => setEnv(event.target.value)} /><small>{t.envHelp}</small><button className="button button-small" onClick={save}>{t.saveEnv}</button></div>
    <div className="inspector-field"><strong>{t.requiredEnv}</strong><div className="tag-row">{variables.length ? variables.map(key => <code key={key}>{key}</code>) : <small>{t.none}</small>}</div></div>
    <div className="inspector-field"><strong>{t.tools}</strong><div className="tag-row">{tools.length ? tools.map(tool => <code key={tool}>{tool}</code>) : <small>{t.none}</small>}</div></div>
    <div className="inspector-actions">
      <button className="button button-small" onClick={() => change(server.name)}><ShieldCheck size={14} />{server.disabled ? t.enable : t.disable}</button>
      <CopyButton value={server.name || ' '} copy={() => copy(server.name)} t={t}>{t.copyServer}</CopyButton>
      <button className="button primary" disabled={!findings.some(item => item.code === 'secret')} onClick={() => sanitize(server.name)}><Sparkles size={15} />{t.sanitize}</button>
    </div>
  </div>
}
