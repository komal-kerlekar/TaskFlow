import { describe, expect, it } from 'vitest'
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
} from '../../src/modules/workspaces/workspace.validation.js'

describe('createWorkspaceSchema', () => {
  it('accepts a minimal workspace (name only)', () => {
    expect(createWorkspaceSchema.parse({ name: 'Design Team' })).toEqual({ name: 'Design Team' })
  })

  it('trims the name and description', () => {
    expect(
      createWorkspaceSchema.parse({ name: '  Design Team  ', description: '  Notes  ' }),
    ).toEqual({
      name: 'Design Team',
      description: 'Notes',
    })
  })

  it('accepts an empty description (it means "no description")', () => {
    const result = createWorkspaceSchema.parse({ name: 'Design Team', description: '' })

    expect(result.description).toBe('')
  })

  it('rejects a missing name', () => {
    const result = createWorkspaceSchema.safeParse({})

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['name'])
    }
  })

  it('rejects a non-string name (malformed input)', () => {
    const result = createWorkspaceSchema.safeParse({ name: 42 })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['name'])
    }
  })

  it('rejects a name shorter than 2 characters after trimming', () => {
    const result = createWorkspaceSchema.safeParse({ name: ' A ' })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['name'])
    }
  })

  it('rejects a name longer than 100 characters', () => {
    const result = createWorkspaceSchema.safeParse({ name: 'a'.repeat(101) })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['name'])
    }
  })

  it('rejects a name containing a newline (control characters)', () => {
    const result = createWorkspaceSchema.safeParse({ name: 'Design\nTeam' })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['name'])
      expect(result.error.issues[0]?.message).toMatch(/control character/)
    }
  })

  it('rejects a name containing a tab or a null byte', () => {
    const nullByteName = `Design${String.fromCharCode(0)}Team`

    for (const name of ['Design\tTeam', nullByteName]) {
      expect(createWorkspaceSchema.safeParse({ name }).success).toBe(false)
    }
  })

  it('rejects a description longer than 500 characters', () => {
    const result = createWorkspaceSchema.safeParse({
      name: 'Design Team',
      description: 'd'.repeat(501),
    })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['description'])
    }
  })

  it('strips unknown fields instead of failing on them', () => {
    const result = createWorkspaceSchema.parse({
      name: 'Design Team',
      ownerId: 'someone-else',
      role: 'admin',
      _id: 'injected',
    })

    expect(result).toEqual({ name: 'Design Team' })
  })
})

describe('updateWorkspaceSchema', () => {
  it('accepts an empty object (no-op update)', () => {
    expect(updateWorkspaceSchema.parse({})).toEqual({})
  })

  it('accepts a partial update with only a name', () => {
    expect(updateWorkspaceSchema.parse({ name: 'New Name' })).toEqual({ name: 'New Name' })
  })

  it('accepts a partial update with only a description', () => {
    expect(updateWorkspaceSchema.parse({ description: 'Notes' })).toEqual({ description: 'Notes' })
  })

  it('rejects a name shorter than 2 characters', () => {
    const result = updateWorkspaceSchema.safeParse({ name: 'A' })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['name'])
    }
  })

  it('rejects null for an optional field (null does not clear a field)', () => {
    const result = updateWorkspaceSchema.safeParse({ name: null })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['name'])
    }
  })

  it('strips unknown fields such as an injected role', () => {
    const result = updateWorkspaceSchema.parse({
      name: 'New Name',
      role: 'member',
      ownerId: 'someone-else',
    })

    expect(result).toEqual({ name: 'New Name' })
  })
})
