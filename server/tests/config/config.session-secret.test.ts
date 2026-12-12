import { describe, expect, it } from 'vitest'
import { resolveSessionSecret } from '../../src/config.js'

/**
 * SESSION_SECRET validation (Milestone 2, Session Infrastructure).
 * The rule: required in every environment, at least 32 characters, and the
 * secret value itself must never appear in an error message.
 */
describe('resolveSessionSecret', () => {
  it('rejects a missing value', () => {
    const result = resolveSessionSecret(undefined)
    expect(result).toHaveProperty('error')
    expect((result as { error: string }).error).toContain('SESSION_SECRET')
  })

  it('rejects an empty value', () => {
    const result = resolveSessionSecret('')
    expect(result).toHaveProperty('error')
  })

  it('rejects a whitespace-only value', () => {
    const result = resolveSessionSecret('     ')
    expect(result).toHaveProperty('error')
  })

  it('rejects a value shorter than 32 characters', () => {
    const result = resolveSessionSecret('a'.repeat(31))
    expect(result).toHaveProperty('error')
    expect((result as { error: string }).error).toContain('32')
  })

  it('accepts a value of exactly 32 characters and returns it unchanged', () => {
    const secret = 's'.repeat(32)
    expect(resolveSessionSecret(secret)).toEqual({ secret })
  })

  it('accepts a longer value and returns it unchanged', () => {
    const secret = 'x'.repeat(64)
    expect(resolveSessionSecret(secret)).toEqual({ secret })
  })

  it('never includes the secret value in an error message', () => {
    const shortSecret = 'my-short-but-identifying-secret'
    const result = resolveSessionSecret(shortSecret)
    expect(result).toHaveProperty('error')
    const message = (result as { error: string }).error
    expect(message).not.toContain(shortSecret)
  })
})
