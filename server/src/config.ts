import { existsSync } from 'node:fs'

export interface AppConfig {
  port: number
  nodeEnv: 'development' | 'production'
  mongodbUri: string
  sessionSecret: string
  clientUrl: string
}

/** The result of validating SESSION_SECRET: either the value or an error. */
type SessionSecretResult = { secret: string } | { error: string }

/** The result of validating CLIENT_URL: either the value or an error. */
type ClientUrlResult = { clientUrl: string } | { error: string }

/** Frontend origin used in development when CLIENT_URL is not set (Vite's default port). */
export const DEFAULT_CLIENT_URL_DEVELOPMENT = 'http://localhost:5173'

/** Minimum length for the session-signing secret (characters). */
export const SESSION_SECRET_MIN_LENGTH = 32

/**
 * Validate SESSION_SECRET without ever printing its value.
 * Required in every environment; at least 32 characters; blank counts as
 * missing. Error messages mention only the rule and, where useful, the
 * received *length* — never the content.
 */
export function resolveSessionSecret(raw: string | undefined): SessionSecretResult {
  if (raw === undefined || raw.trim() === '') {
    return {
      error:
        'SESSION_SECRET is not set. Copy .env.example to .env and generate one with: ' +
        'node -e "console.log(require(\'node:crypto\').randomBytes(48).toString(\'hex\'))"',
    }
  }
  if (raw.length < SESSION_SECRET_MIN_LENGTH) {
    return {
      error: `SESSION_SECRET must be at least ${SESSION_SECRET_MIN_LENGTH} characters long (received ${raw.length}).`,
    }
  }
  return { secret: raw }
}

/** Print a clear configuration error and stop the process before it starts. */
function fail(message: string): never {
  console.error(`[config] ${message}`)
  process.exit(1)
}

/**
 * Validate CLIENT_URL — the single frontend origin that CORS will allow.
 *
 * The value must be an ORIGIN: scheme + host (+ port) only. A path,
 * query, fragment, or embedded credentials make it a different kind of
 * URL and are rejected. The normalized `URL.origin` is returned, so
 * trailing slashes and host casing cannot cause spurious origin mismatches.
 *
 * Required in production; in development a missing (or blank) value falls
 * back to the Vite dev-server origin — the same "dev default" pattern
 * NODE_ENV already uses. Unlike SESSION_SECRET this is not a secret, so a
 * development default is safe. Error messages state the rule and never
 * echo the received value (it could contain credentials).
 */
export function resolveClientUrl(
  raw: string | undefined,
  nodeEnv: 'development' | 'production',
): ClientUrlResult {
  const isMissing = raw === undefined || raw.trim() === ''
  if (isMissing) {
    if (nodeEnv === 'production') {
      return {
        error:
          'CLIENT_URL is not set. It is required in production and must be the frontend origin ' +
          '(for example https://app.example.com).',
      }
    }
    return { clientUrl: DEFAULT_CLIENT_URL_DEVELOPMENT }
  }

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { error: 'CLIENT_URL must be a valid origin URL (for example http://localhost:5173).' }
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: 'CLIENT_URL must start with "http://" or "https://".' }
  }
  if (url.username !== '' || url.password !== '') {
    return { error: 'CLIENT_URL must not contain credentials.' }
  }
  if ((url.pathname !== '/' && url.pathname !== '') || url.search !== '' || url.hash !== '') {
    return {
      error:
        'CLIENT_URL must be an origin only — no path, query, or fragment ' +
        '(for example http://localhost:5173).',
    }
  }
  return { clientUrl: url.origin }
}

/**
 * Load environment variables (from .env if present, without overriding
 * variables already set in the system environment) and validate them.
 * The server never starts with missing or invalid configuration.
 *
 * Scripts in package.json run from the server/ directory, so the
 * relative ".env" path resolves to server/.env.
 */
export function loadConfig(): AppConfig {
  if (existsSync('.env')) {
    process.loadEnvFile('.env')
  }

  const rawPort = process.env.PORT
  if (rawPort === undefined) {
    fail('PORT is not set. Copy .env.example to .env and set PORT.')
  }

  const port = Number(rawPort)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail(`PORT must be an integer between 1 and 65535 (received "${rawPort}").`)
  }

  const rawNodeEnv = process.env.NODE_ENV
  let nodeEnv: AppConfig['nodeEnv'] = 'development'
  if (rawNodeEnv !== undefined) {
    if (rawNodeEnv !== 'development' && rawNodeEnv !== 'production') {
      fail(`NODE_ENV must be "development" or "production" (received "${rawNodeEnv}").`)
    }
    nodeEnv = rawNodeEnv
  }

  const rawMongodbUri = process.env.MONGODB_URI
  if (!rawMongodbUri) {
    fail('MONGODB_URI is not set. Copy .env.example to .env and set MONGODB_URI.')
  }
  if (!rawMongodbUri.startsWith('mongodb://') && !rawMongodbUri.startsWith('mongodb+srv://')) {
    // The value itself is never printed — it may contain credentials.
    fail('MONGODB_URI must start with "mongodb://" or "mongodb+srv://".')
  }

  const sessionSecretResult = resolveSessionSecret(process.env.SESSION_SECRET)
  if ('error' in sessionSecretResult) {
    fail(sessionSecretResult.error)
  }

  const clientUrlResult = resolveClientUrl(process.env.CLIENT_URL, nodeEnv)
  if ('error' in clientUrlResult) {
    fail(clientUrlResult.error)
  }

  return {
    port,
    nodeEnv,
    mongodbUri: rawMongodbUri,
    sessionSecret: sessionSecretResult.secret,
    clientUrl: clientUrlResult.clientUrl,
  }
}
