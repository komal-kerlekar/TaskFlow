import {
  createHash,
  createHmac,
  createSign,
  generateKeyPairSync,
  type KeyObject,
} from 'node:crypto'
import type { CustomFetch } from 'openid-client'
import type { GoogleConfig } from '../../src/config.js'
import { GOOGLE_DISCOVERY_URL, GOOGLE_ISSUER } from '../../src/modules/auth/oidc.js'

/**
 * Offline Google OIDC fixtures (Milestone 4.2 tests).
 *
 * Everything runs against injected fetch responses and locally signed
 * tokens — no test can contact live Google endpoints:
 * - discovery document, JWKS and token responses are served from memory;
 * - ID tokens are signed with node:crypto (RSA-SHA256), so signature
 *   verification runs for real against the published fixture JWKS;
 * - attack variants (rogue signing key, HS256, `none`, forged claims)
 *   are produced by the same builder;
 * - every token-endpoint request is recorded so tests can assert the
 *   authorization code, PKCE verifier, redirect_uri and client auth.
 */

/** The Google configuration every Google test builds its AppConfig from. */
export const FIXTURE_GOOGLE_CONFIG: GoogleConfig = {
  clientId: 'fixture-client-id.apps.googleusercontent.com',
  clientSecret: 'fixture-client-secret-value',
  redirectUri: 'http://localhost:3000/api/v1/auth/google/callback',
}

export const FIXTURE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
export const FIXTURE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
export const FIXTURE_JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs'

/** kid used by every RS256 fixture token (published in the fixture JWKS). */
const KEY_ID = 'fixture-key-1'

/**
 * Two RSA keypairs: `publishedKeys` appears in the JWKS, `rogueKeys` does
 * not — signing with the rogue key reproduces an invalid-signature token
 * that still points at the published kid.
 */
const publishedKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const rogueKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })

const publishedJwk = {
  ...publishedKeys.publicKey.export({ format: 'jwk' }),
  kid: KEY_ID,
  alg: 'RS256',
  use: 'sig',
}

/** Google-shaped discovery document used as an offline fixture. */
const discoveryDocument = {
  issuer: GOOGLE_ISSUER,
  authorization_endpoint: FIXTURE_AUTHORIZATION_ENDPOINT,
  token_endpoint: FIXTURE_TOKEN_ENDPOINT,
  jwks_uri: FIXTURE_JWKS_URI,
  response_types_supported: ['code'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['client_secret_post'],
}

/**
 * The unpublished private key — signing an ID token with it (while keeping
 * the published kid) reproduces an invalid-signature token for tests.
 */
export function rogueSigningKey(): KeyObject {
  return rogueKeys.privateKey
}

/** The S256 PKCE challenge for a verifier — what the start URL must carry. */
export function s256Challenge(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url')
}

/** Claims overridden in a fixture ID token; `null` REMOVES a default claim. */
export type IdTokenClaimOverrides = Record<string, unknown>

export interface BuildIdTokenOptions {
  /** Header `alg` (default RS256). HS256/`none` reproduce attack tokens. */
  alg?: 'RS256' | 'HS256' | 'none'
  /** Sign with this key instead of the published one (invalid signature). */
  signWith?: KeyObject
}

/**
 * Build a signed ID token over sane defaults:
 * iss = pinned Google issuer, aud = fixture client id, fresh iat/exp,
 * verified email, display name — with `nonce` supplied by the caller
 * (tests take it from the authorization URL the start route produced).
 *
 * Pass `null` as a claim value to delete it from the payload (e.g.
 * `{ nonce, email: null }` omits the email claim entirely).
 */
export function buildIdToken(
  claims: IdTokenClaimOverrides & { nonce?: string | null },
  options: BuildIdTokenOptions = {},
): string {
  const nowSeconds = Math.floor(Date.now() / 1000)
  const payload: Record<string, unknown> = {
    iss: GOOGLE_ISSUER,
    sub: 'google-sub-fixture-001',
    aud: FIXTURE_GOOGLE_CONFIG.clientId,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
    email: 'ada.google@example.com',
    email_verified: true,
    name: 'Ada Google',
    ...claims,
  }
  for (const [key, value] of Object.entries(claims)) {
    if (value === null) {
      delete payload[key]
    }
  }

  const alg = options.alg ?? 'RS256'
  const header: Record<string, unknown> =
    alg === 'none' ? { alg, typ: 'JWT' } : { alg, typ: 'JWT', kid: KEY_ID }

  const encodedHeader = base64Url(header)
  const encodedPayload = base64Url(payload)
  const signingInput = `${encodedHeader}.${encodedPayload}`

  if (alg === 'none') {
    return `${signingInput}.`
  }
  if (alg === 'HS256') {
    const mac = createHmac('sha256', FIXTURE_GOOGLE_CONFIG.clientSecret)
      .update(signingInput)
      .digest('base64url')
    return `${signingInput}.${mac}`
  }
  const signer = createSign('RSA-SHA256')
  signer.update(signingInput)
  const signature = signer.sign(options.signWith ?? publishedKeys.privateKey)
  return `${signingInput}.${signature.toString('base64url')}`
}

/** One recorded token-endpoint request. */
export interface TokenRequestRecord {
  url: string
  /** Parsed form body (grant_type, code, redirect_uri, code_verifier, ...). */
  body: Record<string, string>
  /** Client authentication header, when the library sent one. */
  authorization: string | null
}

/**
 * An offline OIDC environment for one test. Configure the mutable fields
 * AFTER creating the app (and usually after starting the flow), then run
 * the callback:
 *
 * - `buildTokenIdToken` — builds the id_token for a successful exchange
 *   (required for success responses; tests close over the flow's nonce).
 * - `tokenFailure` — respond with this status/body instead of a token.
 * - `tokenNetworkError` — throw a TypeError at the token endpoint.
 */
export interface FixtureOidc {
  fetchFn: CustomFetch
  /** Every token-endpoint request received, in order. */
  tokenRequests: TokenRequestRecord[]
  buildTokenIdToken?: (request: TokenRequestRecord) => string
  tokenFailure?: { status: number; body: Record<string, unknown> }
  tokenNetworkError?: boolean
}

/** Create the offline fetch environment. No network access anywhere. */
export function createFixtureOidc(): FixtureOidc {
  const tokenRequests: TokenRequestRecord[] = []

  const fixture: FixtureOidc = {
    fetchFn: async (url, init) => {
      if (url === GOOGLE_DISCOVERY_URL) {
        return jsonResponse(discoveryDocument)
      }
      if (url === FIXTURE_JWKS_URI) {
        return jsonResponse({ keys: [publishedJwk] })
      }
      if (url === FIXTURE_TOKEN_ENDPOINT) {
        if (fixture.tokenNetworkError === true) {
          throw new TypeError('fetch failed')
        }
        const record: TokenRequestRecord = {
          url,
          body: parseFormBody(init.body),
          authorization: init.headers['authorization'] ?? null,
        }
        tokenRequests.push(record)
        if (fixture.tokenFailure !== undefined) {
          return jsonResponse(fixture.tokenFailure.body, fixture.tokenFailure.status)
        }
        if (fixture.buildTokenIdToken === undefined) {
          throw new Error('Fixture received a token request but buildTokenIdToken is not set')
        }
        return jsonResponse({
          access_token: 'fixture-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          id_token: fixture.buildTokenIdToken(record),
        })
      }
      // Anything else means the test wired an endpoint we do not serve —
      // fail loudly rather than silently contacting the real network.
      throw new Error(`Fixture received unexpected fetch: ${url}`)
    },
    tokenRequests,
  }
  return fixture
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function parseFormBody(body: unknown): Record<string, string> {
  // oauth4webapi hands the token request body to fetch as a URLSearchParams
  // instance (client authentication has already added its parameters to it).
  if (body instanceof URLSearchParams) {
    return Object.fromEntries(body)
  }
  if (typeof body !== 'string') {
    return {}
  }
  return Object.fromEntries(new URLSearchParams(body))
}

function base64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}
