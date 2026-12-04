import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveTestDatabaseUri, TEST_DATABASE_NAME } from './test-db.js'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('resolveTestDatabaseUri', () => {
  it('defaults to the local taskflow_test database', () => {
    // Force an empty variable so the test behaves the same regardless of the
    // ambient shell environment.
    vi.stubEnv('MONGODB_TEST_URI', '')

    expect(resolveTestDatabaseUri()).toContain(`/${TEST_DATABASE_NAME}`)
  })

  it('accepts an explicit MONGODB_TEST_URI pointing at the test database', () => {
    const uri = 'mongodb://127.0.0.1:27017/taskflow_test?authSource=admin'
    vi.stubEnv('MONGODB_TEST_URI', uri)

    expect(resolveTestDatabaseUri()).toBe(uri)
  })

  it('refuses a URI pointing at the development database', () => {
    vi.stubEnv('MONGODB_TEST_URI', 'mongodb://127.0.0.1:27017/taskflow')

    // Pin the name actually refused ("taskflow") — not merely the required
    // name, which appears in every refusal message.
    expect(() => resolveTestDatabaseUri()).toThrow(/database "taskflow"/)
  })

  it('refuses a URI with a different database name', () => {
    vi.stubEnv('MONGODB_TEST_URI', 'mongodb://127.0.0.1:27017/taskflow_staging')

    expect(() => resolveTestDatabaseUri()).toThrow(/database "taskflow_staging"/)
  })

  it('refuses a URI with no database name at all', () => {
    vi.stubEnv('MONGODB_TEST_URI', 'mongodb://127.0.0.1:27017')

    expect(() => resolveTestDatabaseUri()).toThrow(/database "\(none\)"/)
  })

  it('refuses a non-MongoDB scheme', () => {
    vi.stubEnv('MONGODB_TEST_URI', 'http://127.0.0.1:27017/taskflow_test')

    expect(() => resolveTestDatabaseUri()).toThrow(/must use the mongodb/)
  })

  it('refuses an unparseable URI without echoing its contents', () => {
    vi.stubEnv('MONGODB_TEST_URI', 'not a valid uri with-secret-credentials')

    let message = ''
    try {
      resolveTestDatabaseUri()
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }

    expect(message).toMatch(/valid MongoDB/i)
    expect(message).not.toContain('secret')
  })
})
