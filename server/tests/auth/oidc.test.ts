import { describe, expect, it, vi } from 'vitest'
import { customFetch, type CustomFetch } from 'openid-client'
import type { GoogleConfig } from '../../src/config.js'
import {
  GOOGLE_DISCOVERY_URL,
  GOOGLE_ISSUER,
  OidcDiscoveryError,
  discoverGoogleClient,
} from '../../src/modules/auth/oidc.js'

/**
 * Google OIDC discovery foundation (Milestone 4.1).
 *
 * Every test runs fully offline: the fetch implementation is injected and
 * returns fixture metadata, so no test can contact live Google endpoints.
 * The fixtures mirror Google's published discovery document shape (issuer,
 * endpoints, PKCE support) without being a live snapshot.
 */

const googleConfig: GoogleConfig = {
  clientId: 'test-client-id.apps.googleusercontent.com',
  clientSecret: 'test-client-secret',
  redirectUri: 'http://localhost:3000/api/v1/auth/google/callback',
}

/** Google-shaped discovery document used as an offline fixture. */
const discoveryFixture = {
  issuer: GOOGLE_ISSUER,
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  userinfo_endpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
  response_types_supported: ['code'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
  code_challenge_methods_supported: ['S256'],
}

function fixtureFetch(body: unknown, status = 200) {
  return vi.fn<CustomFetch>(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  )
}

describe('discoverGoogleClient', () => {
  it('discovers from the pinned Google issuer and builds the client offline', async () => {
    const fetchFn = fixtureFetch(discoveryFixture)

    const configuration = await discoverGoogleClient(googleConfig, { fetchFn })

    // Discovery hit exactly the pinned discovery URL, once — never live Google.
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn.mock.calls[0]?.[0]).toBe(GOOGLE_DISCOVERY_URL)

    // Issuer and endpoints come from the discovery document, not hardcoded values.
    const server = configuration.serverMetadata()
    expect(server.issuer).toBe(GOOGLE_ISSUER)
    expect(server.authorization_endpoint).toBe(discoveryFixture.authorization_endpoint)
    expect(server.token_endpoint).toBe(discoveryFixture.token_endpoint)
    expect(server.jwks_uri).toBe(discoveryFixture.jwks_uri)
    expect(server.supportsPKCE('S256')).toBe(true)

    // Client identity comes from our validated configuration.
    expect(configuration.clientMetadata().client_id).toBe(googleConfig.clientId)
    expect(configuration.clientMetadata().client_secret).toBe(googleConfig.clientSecret)
  })

  it('reuses the injected fetch for future requests, keeping later steps offline too', async () => {
    const fetchFn = fixtureFetch(discoveryFixture)

    const configuration = await discoverGoogleClient(googleConfig, { fetchFn })

    expect(configuration[customFetch]).toBe(fetchFn)
  })

  it('rejects discovery metadata whose issuer is not the pinned Google issuer', async () => {
    const fetchFn = fixtureFetch({ ...discoveryFixture, issuer: 'https://evil.example.com' })

    const error = await discoverGoogleClient(googleConfig, { fetchFn }).catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(OidcDiscoveryError)
    expect((error as Error).cause).toBeDefined()
    expect((error as Error).message).not.toContain(googleConfig.clientSecret)
  })

  it('rejects malformed discovery metadata (issuer missing)', async () => {
    const fetchFn = fixtureFetch({ authorization_endpoint: discoveryFixture.authorization_endpoint })

    await expect(discoverGoogleClient(googleConfig, { fetchFn })).rejects.toBeInstanceOf(OidcDiscoveryError)
  })

  it('rejects a non-200 discovery response', async () => {
    const fetchFn = fixtureFetch(discoveryFixture, 500)

    await expect(discoverGoogleClient(googleConfig, { fetchFn })).rejects.toBeInstanceOf(OidcDiscoveryError)
  })

  it('normalizes network failures into the typed discovery error', async () => {
    const fetchFn = vi.fn<CustomFetch>(async () => {
      throw new TypeError('fetch failed')
    })

    await expect(discoverGoogleClient(googleConfig, { fetchFn })).rejects.toBeInstanceOf(OidcDiscoveryError)
  })
})

describe('Google OIDC pins', () => {
  it('pins the Google issuer and its discovery URL', () => {
    expect(GOOGLE_ISSUER).toBe('https://accounts.google.com')
    expect(GOOGLE_DISCOVERY_URL).toBe('https://accounts.google.com/.well-known/openid-configuration')
  })
})
