import { describe, expect, it } from 'vitest'
import { audit, sanitize } from './mcp-auditor'
import { parseConfig } from './mcp-translator'

const sample = {
  servers: {
    local: {
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'my-package@latest', '--password=sensitive123', '--allow-all'],
      env: { GITHUB_TOKEN: 'ghp_AtlasDemonstrationToken0000001234', OPENAI_API_KEY: 'sk-AtlasDemonstrationToken1234', SAFE: '${env:SAFE}' },
      autoApprove: ['*'],
    },
    remote: { type: 'http', url: 'http://example.test/mcp', headers: { Authorization: 'Bearer sample.token.value' } },
    loopback: { type: 'http', url: 'http://127.0.0.1:1234/mcp' },
  },
}

describe('security audit', () => {
  it('flags tokens in env, args, and headers without recording the literal value', () => {
    const { findings, score } = audit(parseConfig(JSON.stringify(sample, null, 2)))
    expect(findings.filter(item => item.code === 'secret')).toHaveLength(4)
    expect(findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'unpinned', server: 'local' }),
      expect.objectContaining({ code: 'permissions', field: 'args' }),
      expect.objectContaining({ code: 'permissions', field: 'autoApprove' }),
      expect.objectContaining({ code: 'http', server: 'remote' }),
    ]))
    expect(findings.some(item => item.server === 'loopback')).toBe(false)
    expect(JSON.stringify(findings)).not.toContain('sensitive123')
    expect(score).toBe(12)
  })

  it('creates password inputs, preserves bearer/argument prefixes and leaves existing refs alone', () => {
    const result = sanitize(parseConfig(JSON.stringify(sample)))
    const parsed = JSON.parse(result.output)
    expect(result.count).toBe(4)
    expect(parsed.servers.remote.headers.Authorization).toBe('Bearer ${input:auth_token}')
    expect(parsed.servers.local.args).toContain('--password=${input:password}')
    expect(parsed.servers.local.env.SAFE).toBe('${env:SAFE}')
    expect(parsed.inputs).toHaveLength(4)
    expect(parsed.inputs.every((input: { password: boolean }) => input.password)).toBe(true)
    expect(audit(parseConfig(result.output)).findings.some(item => item.code === 'secret')).toBe(false)
  })

  it('handles multiple distinct credentials with the same suggested name and supports a per-server edit', () => {
    const result = sanitize(parseConfig(JSON.stringify(sample)), 'remote', ['auth_token'])
    const parsed = JSON.parse(result.output)
    expect(result.count).toBe(1)
    expect(parsed.servers.local).toEqual(sample.servers.local)
    expect(parsed.servers.remote.headers.Authorization).toBe('Bearer ${input:auth_token_2}')
  })

  it('uses native Codex environment and bearer token fields', () => {
    const result = sanitize(parseConfig(`[mcp_servers.worker]
command = "node"
[mcp_servers.worker.env]
WORKER_TOKEN = "worker-token-value"

[mcp_servers.remote]
url = "https://mcp.example.test"
[mcp_servers.remote.http_headers]
Authorization = "Bearer abcdef0123456"`))
    expect(result.count).toBe(2)
    expect(result.output).toContain('env_vars = [ "WORKER_TOKEN" ]')
    expect(result.output).toContain('bearer_token_env_var = "AUTH_TOKEN"')
    expect(audit(parseConfig(result.output)).score).toBe(100)
  })

  it('flags shell interpreters and relative paths, and accepts pinned packages and IPv6 loopback', () => {
    const model = parseConfig(JSON.stringify({ servers: {
      shell: { command: '/bin/sh', args: ['-c', 'echo hello'] },
      relative: { command: './tool', args: [] },
      pinned: { command: 'npx', args: ['--yes', 'example@1.2.3'] },
      ipv6: { url: 'http://[::1]:3000/mcp' },
    } }))
    expect(audit(model).findings.map(finding => finding.code)).toEqual(['shell', 'relative'])
  })
})
