import { clients, isRecord, type Client, type Source } from './mcp-translator'
import { examples } from './examples'

export interface Workspace { id: string; title: string; source: Source; target: Client; text: string; hint: string }
export interface History { id: string; date: string; title: string; source: Source; target: Client; text: string; hint: string; score: number | null }
export interface Profile { id: string; title: string; client: Client }
export interface State {
  version: 1
  language: 'en' | 'pt'
  active: string
  workspaces: Workspace[]
  history: History[]
  profiles: Profile[]
}
export const initialState: State = {
  version: 1, language: 'en', active: examples[0].id,
  workspaces: [{ id: examples[0].id, title: examples[0].title, source: examples[0].client, target: examples[0].target, text: examples[0].text, hint: '' }],
  history: [],
  profiles: [],
}
const key = 'mcpatlas.state.v1'
let database: Promise<IDBDatabase> | undefined
function db() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mcpatlas', 1)
    const timeout = setTimeout(() => reject(new Error('Storage unavailable')), 2000)
    request.onupgradeneeded = () => request.result.createObjectStore('data')
    request.onsuccess = () => { clearTimeout(timeout); resolve(request.result) }
    request.onerror = () => { clearTimeout(timeout); reject(request.error) }
    request.onblocked = () => { clearTimeout(timeout); reject(new Error('Storage blocked')) }
  })
}
async function access(write?: State) {
  const instance = await db()
  return new Promise<unknown>((resolve, reject) => {
    const transaction = instance.transaction('data', write ? 'readwrite' : 'readonly')
    const store = transaction.objectStore('data')
    const request = write ? store.put(write, key) : store.get(key)
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = transaction.onerror = () => reject(transaction.error)
  })
}
const isClient = (value: unknown): value is Client => typeof value === 'string' && Object.hasOwn(clients, value)
const base = (item: Record<string, unknown>) => typeof item.id === 'string' && Boolean(item.id) && typeof item.title === 'string'
const config = (item: Record<string, unknown>) => typeof item.text === 'string' && typeof item.hint === 'string' && (item.source === 'auto' || isClient(item.source)) && isClient(item.target)
const list = (value: unknown, valid: (item: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every(item => isRecord(item) && base(item) && valid(item)) && new Set(value.map(item => item.id)).size === value.length
export function validateBackup(value: unknown): State {
  if (!isRecord(value) || value.version !== 1 || !['en', 'pt'].includes(String(value.language)) ||
    !list(value.workspaces, config) || !list(value.history, item => config(item) && typeof item.date === 'string' && Number.isFinite(Date.parse(item.date)) && (item.score === null || (typeof item.score === 'number' && item.score >= 0 && item.score <= 100))) ||
    !list(value.profiles, item => isClient(item.client)) ||
    !(value.workspaces as Workspace[]).some(item => item.id === value.active)) throw new Error('Invalid MCPAtlas backup')
  return value as unknown as State
}
type StorageMode = 'indexedDB' | 'localStorage' | 'memory'
export async function loadState(): Promise<{ state: State; mode: StorageMode }> {
  let stored: unknown
  let mode: StorageMode = 'indexedDB'
  try { stored = await access() } catch { mode = 'localStorage' }
  try {
    const backup = localStorage.getItem(key)
    if (backup) stored = JSON.parse(backup)
  } catch {
    if (mode === 'localStorage') mode = 'memory'
  }
  try { return { state: stored ? validateBackup(stored) : initialState, mode } }
  catch { return { state: initialState, mode } }
}
export async function saveState(state: State): Promise<StorageMode> {
  try {
    await access(state)
    try { localStorage.removeItem(key) } catch { /* IndexedDB write succeeded. */ }
    return 'indexedDB'
  } catch {
    try { localStorage.setItem(key, JSON.stringify(state)); return 'localStorage' }
    catch { return 'memory' }
  }
}
