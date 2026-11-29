import mongoose from 'mongoose'

export type DatabaseStatus =
  | 'connected'
  | 'connecting'
  | 'disconnected'
  | 'disconnecting'
  | 'unknown'

/** Maps mongoose's numeric readyState to a safe, report-friendly status. */
const STATUS_BY_READY_STATE: Record<number, DatabaseStatus> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
}

/**
 * Current database connection status.
 * Safe to expose (for example in the health endpoint) — it never includes
 * the connection string, host, or credentials.
 */
export function getDatabaseStatus(): DatabaseStatus {
  return STATUS_BY_READY_STATE[mongoose.connection.readyState] ?? 'unknown'
}

/**
 * Connect to MongoDB. Must succeed before the server starts listening.
 * On failure, logs a message that never contains the connection string or
 * credentials, then rejects so the caller can shut the process down.
 */
export async function connectDatabase(
  uri: string,
  nodeEnv: 'development' | 'production',
): Promise<void> {
  mongoose.connection
    .on('disconnected', () => console.warn('[database] Disconnected from MongoDB'))
    .on('reconnected', () => console.log('[database] Reconnected to MongoDB'))

  try {
    // serverSelectionTimeoutMS: fail fast (5s) instead of the 30s default.
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error'
    // Development: show the driver's message with the URI removed.
    // Production: show only a generic, non-sensitive hint.
    const detail =
      nodeEnv === 'development' && error instanceof Error
        ? error.message.replaceAll(uri, '[redacted]')
        : 'Verify MONGODB_URI and that MongoDB is reachable.'
    console.error(`[database] Connection failed (${name}): ${detail}`)
    throw new Error('Database connection failed')
  }

  console.log('[database] MongoDB connected')
}

/** Close the database connection (used during graceful shutdown). */
export async function disconnectDatabase(): Promise<void> {
  await mongoose.connection.close()
  console.log('[database] MongoDB connection closed')
}
