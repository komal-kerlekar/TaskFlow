import { describe, expect, it } from 'vitest'
import { GOOGLE_CALLBACK_PATH, resolveGoogleConfig } from '../../src/config.js'

/**
 * Google OIDC configuration (Milestone 4.1).
 *
 * The rules: all three GOOGLE_* variables together enable the feature; none
 * of them disables it in development (required in production); a partial set
 * is an error in every environment; the redirect URI must be the exact
 * callback URL Google redirects to. Error messages mention rules and
 * variable names but never echo a value — the assertions at the bottom
 * prove the client secret and client id never leak into them.
 */

const VALID = {
  clientId: 'test-client-id.apps.googleusercontent.com',
  clientSecret: 'test-client-secret-VALUE-MUST-NOT-ECHO',
  redirectUri: 'http://localhost:3000/api/v1/auth/google/callback',
}

function resolve(
  raw: { clientId?: string; clientSecret?: string; redirectUri?: string },
  nodeEnv: 'development' | 'production' = 'development',
) {
  return resolveGoogleConfig(
    {
      clientId: raw.clientId,
      clientSecret: raw.clientSecret,
      redirectUri: raw.redirectUri,
    },
    nodeEnv,
  )
}

function errorMessageOf(result: ReturnType<typeof resolve>): string {
  if (!('error' in result)) {
    throw new Error('expected an error result')
  }
  return result.error
}

describe('resolveGoogleConfig', () => {
  // --- development: feature disabled when nothing is set ---

  it('disables the feature in development when nothing is set', () => {
    expect(resolve({})).toEqual({ google: undefined })
  })

  it('treats blank values as missing in development', () => {
    expect(resolve({ clientId: '   ', clientSecret: '', redirectUri: '\t\n' })).toEqual({ google: undefined })
  })

  // --- development: feature enabled when complete and valid ---

  it('enables the feature in development with a complete valid configuration', () => {
    expect(resolve(VALID)).toEqual({ google: VALID })
  })

  it('trims accidental whitespace around the values', () => {
    const result = resolve({
      clientId: `  ${VALID.clientId}\n`,
      clientSecret: ` ${VALID.clientSecret} `,
      redirectUri: ` ${VALID.redirectUri} `,
    })
    expect(result).toEqual({ google: VALID })
  })

  it('accepts https and any host or port in development with the exact callback path', () => {
    const redirectUri = 'https://app.example.com:8443/api/v1/auth/google/callback'
    expect(resolve({ ...VALID, redirectUri })).toEqual({
      google: { ...VALID, redirectUri },
    })
  })

  // --- partial configuration is an error in every environment ---

  it('rejects a partial configuration in development, naming only the missing variables', () => {
    const result = resolve({ clientId: VALID.clientId })
    const message = errorMessageOf(result)
    expect(message).toContain('GOOGLE_CLIENT_SECRET')
    expect(message).toContain('GOOGLE_REDIRECT_URI')
    expect(message).not.toContain('GOOGLE_CLIENT_ID')
    expect(message).not.toContain(VALID.clientId)
  })

  it('rejects a partial configuration in production too', () => {
    const result = resolve({ clientSecret: VALID.clientSecret }, 'production')
    const message = errorMessageOf(result)
    expect(message).toContain('GOOGLE_CLIENT_ID')
    expect(message).toContain('GOOGLE_REDIRECT_URI')
    expect(message).not.toContain('GOOGLE_CLIENT_SECRET')
    expect(message).not.toContain(VALID.clientSecret)
  })

  // --- production: configuration required, https required ---

  it('fails fast in production when nothing is set', () => {
    const message = errorMessageOf(resolve({}, 'production'))
    expect(message).toContain('GOOGLE_CLIENT_ID')
    expect(message).toContain('required in production')
  })

  it('enables the feature in production with an https redirect URI', () => {
    const redirectUri = 'https://app.example.com/api/v1/auth/google/callback'
    expect(resolve({ ...VALID, redirectUri }, 'production')).toEqual({
      google: { ...VALID, redirectUri },
    })
  })

  it('rejects a plain http redirect URI in production', () => {
    const message = errorMessageOf(resolve(VALID, 'production'))
    expect(message).toContain('https')
  })

  // --- redirect URI validation ---

  it('rejects a redirect URI that is not a URL', () => {
    expect(resolve({ ...VALID, redirectUri: 'not a url' })).toHaveProperty('error')
  })

  it('rejects non-http(s) schemes', () => {
    expect(resolve({ ...VALID, redirectUri: 'ftp://localhost/api/v1/auth/google/callback' })).toHaveProperty('error')
  })

  it('rejects credentials in the redirect URI', () => {
    expect(
      resolve({ ...VALID, redirectUri: 'http://user:pass@localhost:3000/api/v1/auth/google/callback' }),
    ).toHaveProperty('error')
  })

  it('rejects a query string in the redirect URI', () => {
    expect(resolve({ ...VALID, redirectUri: `${VALID.redirectUri}?x=1` })).toHaveProperty('error')
  })

  it('rejects a fragment in the redirect URI', () => {
    expect(resolve({ ...VALID, redirectUri: `${VALID.redirectUri}#frag` })).toHaveProperty('error')
  })

  it('rejects an origin-only redirect URI (callback path missing)', () => {
    expect(resolve({ ...VALID, redirectUri: 'http://localhost:3000' })).toHaveProperty('error')
  })

  it('rejects a wrong or trailing-slash callback path', () => {
    expect(resolve({ ...VALID, redirectUri: 'http://localhost:3000/api/v1/auth/google' })).toHaveProperty('error')
    expect(resolve({ ...VALID, redirectUri: `${VALID.redirectUri}/` })).toHaveProperty('error')
  })

  // --- error messages never contain configuration values ---

  it('never echoes configuration values in error messages', () => {
    const results = [
      resolve({ clientId: VALID.clientId }),
      resolve({ clientId: VALID.clientId, clientSecret: VALID.clientSecret }),
      resolve({}, 'production'),
      resolve(VALID, 'production'),
      resolve({ ...VALID, redirectUri: 'not a url' }, 'production'),
      resolve({ ...VALID, redirectUri: 'http://user:pass@localhost:3000/api/v1/auth/google/callback' }, 'production'),
    ]
    for (const result of results) {
      const message = errorMessageOf(result)
      expect(message).not.toContain(VALID.clientSecret)
      expect(message).not.toContain(VALID.clientId)
    }
  })

  // --- the callback path constant is the route Google will redirect to ---

  it('pins the exact callback path Google redirects to', () => {
    expect(GOOGLE_CALLBACK_PATH).toBe('/api/v1/auth/google/callback')
  })
})
