import { describe, expect, it } from 'vitest'
import { DEFAULT_CLIENT_URL_DEVELOPMENT, resolveClientUrl } from '../../src/config.js'

/**
 * CLIENT_URL validation (Milestone 2, CSRF and CORS).
 *
 * The rule: must be an origin URL (scheme + host + port only — no path,
 * query, fragment, or credentials). Required in production; development
 * falls back to the Vite dev-server origin. Error messages mention the
 * rule but never echo the received value.
 */
describe('resolveClientUrl', () => {
  it('uses the development default when the value is missing', () => {
    expect(resolveClientUrl(undefined, 'development')).toEqual({
      clientUrl: DEFAULT_CLIENT_URL_DEVELOPMENT,
    })
    expect(DEFAULT_CLIENT_URL_DEVELOPMENT).toBe('http://localhost:5173')
  })

  it('treats a blank value as missing in development', () => {
    expect(resolveClientUrl('', 'development')).toEqual({
      clientUrl: DEFAULT_CLIENT_URL_DEVELOPMENT,
    })
    expect(resolveClientUrl('     ', 'development')).toEqual({
      clientUrl: DEFAULT_CLIENT_URL_DEVELOPMENT,
    })
  })

  it('requires a value in production', () => {
    const result = resolveClientUrl(undefined, 'production')
    expect(result).toHaveProperty('error')
    expect((result as { error: string }).error).toContain('CLIENT_URL')
  })

  it('requires a value when production has only whitespace', () => {
    const result = resolveClientUrl('   ', 'production')
    expect(result).toHaveProperty('error')
  })

  it('rejects a value that is not a URL', () => {
    const result = resolveClientUrl('not-a-url', 'development')
    expect(result).toHaveProperty('error')
    expect((result as { error: string }).error).toContain('CLIENT_URL')
  })

  it('rejects a URL with a path', () => {
    const result = resolveClientUrl('http://localhost:5173/app', 'development')
    expect(result).toHaveProperty('error')
  })

  it('rejects a URL with a query string', () => {
    const result = resolveClientUrl('http://localhost:5173?token=abc', 'development')
    expect(result).toHaveProperty('error')
  })

  it('rejects a URL with a fragment', () => {
    const result = resolveClientUrl('http://localhost:5173/#section', 'development')
    expect(result).toHaveProperty('error')
  })

  it('rejects a URL that embeds credentials', () => {
    const result = resolveClientUrl('http://user:pass@localhost:5173', 'development')
    expect(result).toHaveProperty('error')
    // The received value (which contains a password) must never be echoed.
    expect((result as { error: string }).error).not.toContain('user:pass')
  })

  it('rejects a non-http(s) scheme', () => {
    const result = resolveClientUrl('ftp://localhost:5173', 'development')
    expect(result).toHaveProperty('error')
  })

  it('never echoes an invalid value in an error message', () => {
    const raw = 'oops-not-a-url-unique-marker'
    const result = resolveClientUrl(raw, 'development')
    expect(result).toHaveProperty('error')
    expect((result as { error: string }).error).not.toContain(raw)
  })

  it('accepts a plain http origin and returns it unchanged', () => {
    expect(resolveClientUrl('http://localhost:5173', 'development')).toEqual({
      clientUrl: 'http://localhost:5173',
    })
  })

  it('accepts an https origin in production', () => {
    expect(resolveClientUrl('https://app.example.com', 'production')).toEqual({
      clientUrl: 'https://app.example.com',
    })
  })

  it('normalizes a trailing slash to a bare origin', () => {
    expect(resolveClientUrl('http://localhost:5173/', 'development')).toEqual({
      clientUrl: 'http://localhost:5173',
    })
  })

  it('normalizes host casing', () => {
    expect(resolveClientUrl('http://App.Example.COM', 'production')).toEqual({
      clientUrl: 'http://app.example.com',
    })
  })
})
