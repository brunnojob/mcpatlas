import { Fragment, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Check, ChevronDown, CircleAlert, Copy, FileCode2, ScanLine, ShieldAlert, ShieldCheck } from 'lucide-react'
import { clients, type Client, type Source } from './lib/mcp-translator'
import { findingText, type Language, type Messages } from './i18n'
import type { Finding } from './lib/mcp-auditor'

export function ClientSelect({ value, change, automatic, t, label }: {
  value: Source; change: (value: Source) => void; automatic?: boolean; t: Messages; label: string
}) {
  return <div className="client-select">
    <span className={`client-icon client-${value}`} aria-hidden="true">{value === 'auto' ? <ScanLine size={13} /> : value === 'vscode' ? '❮' : clients[value].short[0]}</span>
    <select aria-label={label} value={value} onChange={event => change(event.target.value as Client)}>
      {automatic && <option value="auto">{t.auto}</option>}
      {Object.entries(clients).map(([id, client]) => <option key={id} value={id}>{client.label}</option>)}
    </select>
    <ChevronDown size={13} aria-hidden="true" />
  </div>
}

const tokenPattern = /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|'[^']*'|\b(?:true|false|null|\d+(?:\.\d+)?)\b|\/\/.*$|#.*$|\$\{[^}]+\})/g
function ColoredLine({ text }: { text: string }) {
  const parts = text.split(tokenPattern)
  return <>{parts.map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>
    const next = parts[index + 1]
    const kind = /^["']/.test(part) ? (/^\s*:/.test(next) ? 'key' : 'string')
      : /^(?:\/\/|#)/.test(part) ? 'comment' : 'literal'
    return <span className={`tok-${kind}`} key={index}>{part}</span>
  })}</>
}

function changes(before: string, after: string) {
  const a = before.split('\n'), b = after.split('\n')
  const removed = new Set<number>(), added = new Set<number>()
  if (a.length * b.length > 250000) {
    a.forEach((line, index) => { if (line !== b[index]) removed.add(index) })
    b.forEach((line, index) => { if (line !== a[index]) added.add(index) })
    return { removed, added }
  }
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? 1 + table[i + 1][j + 1] : Math.max(table[i + 1][j], table[i][j + 1])
  }
  let i = 0, j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++ }
    else if (i < a.length && (j === b.length || table[i + 1][j] >= table[i][j + 1])) removed.add(i++)
    else added.add(j++)
  }
  return { removed, added }
}
export { changes }

export function CodeEditor({ value, onChange, editorRef, label, marked, variant, invalid, placeholder }: {
  value: string; onChange?: (value: string) => void; editorRef?: RefObject<HTMLTextAreaElement | null>;
  label: string; marked?: Set<number>; variant?: 'added' | 'removed'; invalid?: Set<number>; placeholder?: string
}) {
  const code = useRef<HTMLPreElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const [own, setOwn] = useState(false)
  const lines = useMemo(() => value.split('\n'), [value])
  return <div className={`code-editor ${onChange ? 'editable' : ''}`} data-editor={variant} onClick={() => { if (onChange) editorRef?.current?.focus() }}>
    <div className="code-gutter" ref={gutter} aria-hidden="true">
      {lines.map((_, i) => <div key={i} className={`${marked?.has(i) ? 'mark-' + variant : ''} ${invalid?.has(i + 1) ? 'bad-line' : ''}`}>{i + 1}</div>)}
    </div>
    <div className="code-contents">
      <pre ref={code} className="code-layer" aria-hidden="true">
        {value ? lines.map((line, i) => <div key={i} className={`code-line ${marked?.has(i) ? 'mark-' + variant : ''}`}><ColoredLine text={line} />{'\u200b'}</div>) : <span className="code-placeholder">{placeholder}</span>}
      </pre>
      <textarea ref={editorRef} aria-label={label} value={value} readOnly={!onChange} spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off"
        className={`code-input ${own && !onChange ? 'selecting' : ''}`}
        onChange={event => onChange?.(event.target.value)}
        onFocus={() => setOwn(true)} onBlur={() => setOwn(false)}
        onScroll={event => {
          if (code.current) { code.current.scrollTop = event.currentTarget.scrollTop; code.current.scrollLeft = event.currentTarget.scrollLeft }
          if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop
        }}
      />
    </div>
  </div>
}

export function Score({ score, t }: { score: number | null; t: Messages }) {
  const color = score === null ? 'muted' : score >= 90 ? 'green' : score >= 50 ? 'amber' : 'red'
  return <div className="score-block">
    <div className={`score-ring ${color}`} style={{ '--score': `${score ?? 0}%` } as CSSProperties}><strong>{score ?? '–'}</strong><span>/ 100</span></div>
    <div><span className="score-label">{t.score}</span><div className={`score-state ${color}`}><i />{score === null ? t.warning : score >= 90 ? t.safe : t.warning}</div></div>
  </div>
}

export function FindingItem({ item, lang, t, jump, full, help }: {
  item: Finding; lang: Language; t: Messages; jump?: () => void; full?: boolean; help?: boolean
}) {
  const [en, pt, helpEn, helpPt] = findingText[item.code]
  const Icon = item.severity === 'critical' ? ShieldAlert : CircleAlert
  return <button type="button" className={`finding ${item.severity} ${full ? 'finding-full' : ''}`} onClick={jump}>
    <Icon size={15} />
    <span><strong>{lang === 'en' ? en : pt}</strong>
      <small>{[item.server, item.field, `${t.line} ${item.line}`].filter(Boolean).join(' · ')}</small>
      {(full || help) && <span className="finding-help">{lang === 'en' ? helpEn : helpPt}{item.detail && item.code !== 'syntax' ? ` (${item.detail})` : ''}</span>}
    </span>
  </button>
}

export function CopyButton({ value, copy, t, children }: { value: string; copy: (value: string) => void; t: Messages; children?: ReactNode }) {
  return <button className="button button-small" type="button" disabled={!value} onClick={() => copy(value)}><Copy size={13} />{children ?? t.copy}</button>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><FileCode2 size={24} /><p>{children}</p></div>
}

export function Ok({ t }: { t: Messages }) {
  return <div className="ok"><ShieldCheck size={17} /><span>{t.noIssues}</span></div>
}

export function Toast({ children }: { children: ReactNode }) {
  return <div className="toast" role="status"><Check size={16} />{children}</div>
}
