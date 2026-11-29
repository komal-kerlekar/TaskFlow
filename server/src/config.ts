import { existsSync } from 'node:fs'

export interface AppConfig {
  port: number
  nodeEnv: 'development' | 'production'
  mongodbUri: string
}

/** Print a clear configuration error and stop the process before it starts. */
function fail(message: string): never {
  console.error(`[config] ${message}`)
  process.exit(1)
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

  return { port, nodeEnv, mongodbUri: rawMongodbUri }
}
