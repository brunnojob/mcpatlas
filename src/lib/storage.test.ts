import { expect, it } from 'vitest'
import { initialState, validateBackup } from './storage'

it('round-trips workspaces, profiles, audit history and language in a single backup', () => {
  const state = {
    ...initialState,
    language: 'pt',
    history: [{ ...initialState.workspaces[0], score: 78, date: '2026-01-01T12:00:00Z' }],
    profiles: [{ id: 'worker', title: 'Worker', client: 'codex' }],
  }
  expect(validateBackup(JSON.parse(JSON.stringify(state)))).toEqual(state)
})

it('rejects unknown clients, duplicate IDs and missing active workspaces', () => {
  expect(() => validateBackup({ ...initialState, active: 'missing' })).toThrow()
  expect(() => validateBackup({ ...initialState, workspaces: [...initialState.workspaces, ...initialState.workspaces] })).toThrow()
  expect(() => validateBackup({ ...initialState, profiles: [{ id: 'x', title: 'x', client: 'constructor' }] })).toThrow()
})
