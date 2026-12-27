import {
  customFetch,
  discovery,
  enableNonRepudiationChecks,
  type Configuration,
  type CustomFetch,
} from 'openid-client'
import type { GoogleConfig } from '../../config.js'

/**
 * Google OIDC foundation (Milestone 4.1).
 *
 * This module only performs Authorization Server Metadata *discovery* and
 * builds the client `Configuration`. It deliberately contains no token
 * exchange, no state/nonce/PKCE transaction handling, and no ID token
 * validation — those belong to the start/callback endpoints (Milestone 4.2).
 *
 * Design rules:
 * - The issuer is pinned in code (GOOGLE_ISSUER) and passed to discovery as
 *   the expected issuer; openid-client rejects discovery metadata whose
 *   issuer does not match, and we re-assert the pin afterwards as defense in
 *   depth.
 * - Endpoints (authorization, token, JWKS, ...) come from the discovery
 *   document — never from hardcoded URLs. The JWKS fetched later is Google's
 *   published JWKS, so ID token signatures are verified by the library
 *   against Google's keys, never by hand-rolled JWT code. Signature
 *   verification is opt-in in openid-client v6, so the Configuration is
 *   built with `enableNonRepudiationChecks` (Milestone 4.2).
 * - Discovery failures are normalized into one typed error whose message
 *   states only what failed; configuration values are never echoed. The
 *   original error is preserved as `cause` for server-side logging.
 * - The fetch implementation is injectable so every test runs offline
 *   against fixtures; production uses global fetch over HTTPS.
 */

/** Pinned Google OIDC issuer — the only issuer discovery may return. */
export const GOOGLE_ISSUER = 'https://accounts.google.com'

/** Discovery document URL derived from the pinned issuer (informational: openid-client builds it from the issuer). */
export const GOOGLE_DISCOVERY_URL = 'https://accounts.google.com/.well-known/openid-configuration'

/** Raised when Google OIDC discovery fails or returns metadata we do not trust. */
export class OidcDiscoveryError extends Error {
  override readonly name = 'OidcDiscoveryError'

  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
  }
}

export interface DiscoverGoogleClientOptions {
  /** Injectable fetch implementation; tests pass an offline fixture. */
  fetchFn?: CustomFetch
}

/**
 * Discover Google's OIDC metadata and build the client Configuration.
 *
 * @throws {OidcDiscoveryError} when discovery fails (network error, HTTP
 *   error, malformed metadata, or an issuer other than GOOGLE_ISSUER).
 */
export async function discoverGoogleClient(
  config: GoogleConfig,
  options: DiscoverGoogleClientOptions = {},
): Promise<Configuration> {
  let configuration: Configuration
  try {
    configuration = await discovery(
      new URL(GOOGLE_ISSUER),
      config.clientId,
      config.clientSecret,
      undefined,
      {
        ...(options.fetchFn === undefined ? {} : { [customFetch]: options.fetchFn }),
        // Milestone 4.2: ID token SIGNATURE validation is opt-in in
        // openid-client v6 (without this the library checks claims only and
        // would accept any signature). enableNonRepudiationChecks makes
        // authorizationCodeGrant verify the ID token against the discovery
        // metadata's JWKS (Google's published keys), and additionally
        // requires `nonce` when present — which we always send.
        execute: [enableNonRepudiationChecks],
      },
    )
  } catch (cause) {
    // Normalize every failure mode (issuer mismatch, invalid metadata,
    // network errors) into one typed error; `cause` keeps the original.
    throw new OidcDiscoveryError('Google OIDC discovery failed', { cause })
  }

  // Defense in depth: discovery() already rejects a mismatched issuer, but
  // re-asserting the pin here means a future library behavior change cannot
  // silently widen which issuer this server trusts.
  if (configuration.serverMetadata().issuer !== GOOGLE_ISSUER) {
    throw new OidcDiscoveryError('Google OIDC discovery returned an unexpected issuer')
  }

  return configuration
}
