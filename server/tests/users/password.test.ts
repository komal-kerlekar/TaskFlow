import argon2 from 'argon2'
import { describe, expect, it, vi } from 'vitest'
import { hashPassword, verifyPassword } from '../../src/modules/users/password.js'

describe('hashPassword', () => {
  it('produces an Argon2id encoded hash instead of the plaintext', async () => {
    const hash = await hashPassword('correct horse battery staple')

    expect(hash).not.toBe('correct horse battery staple')
    expect(hash).toMatch(/^\$argon2id\$/)
  })

  it('uses the approved OWASP Argon2id parameters (m=19456, t=2, p=1)', async () => {
    const hash = await hashPassword('correct horse battery staple')

    expect(hash).toContain('m=19456,t=2,p=1')
  })

  it('salts every hash: the same password produces different hashes', async () => {
    const first = await hashPassword('same password twice')
    const second = await hashPassword('same password twice')

    expect(first).not.toBe(second)
  })
})

describe('verifyPassword', () => {
  it('returns true for the correct password', async () => {
    const hash = await hashPassword('correct horse battery staple')

    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true)
  })

  it('returns false for an incorrect password', async () => {
    const hash = await hashPassword('correct horse battery staple')

    expect(await verifyPassword('wrong password', hash)).toBe(false)
  })

  it('returns false for a malformed hash instead of throwing', async () => {
    expect(await verifyPassword('anything', 'not-a-real-hash')).toBe(false)
  })

  it('returns false for an empty hash', async () => {
    expect(await verifyPassword('anything', '')).toBe(false)
  })

  it('returns false for a truncated Argon2id hash instead of throwing', async () => {
    expect(await verifyPassword('anything', '$argon2id$')).toBe(false)
  })

  it('propagates unexpected Argon2 errors instead of reporting an incorrect password', async () => {
    // A real operational failure (native allocator/binding fault) cannot be
    // induced deterministically without destabilizing the machine, so the
    // Argon2 entry point is stubbed to reject with a non-parser error.
    const hash = await hashPassword('correct horse battery staple')
    const spy = vi.spyOn(argon2, 'verify').mockRejectedValueOnce(new Error('native failure'))

    try {
      await expect(verifyPassword('whatever', hash)).rejects.toThrow('native failure')
    } finally {
      spy.mockRestore()
    }
  })
})
