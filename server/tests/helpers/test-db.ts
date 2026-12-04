import mongoose from 'mongoose'

/** The ONLY database name the test suite is ever allowed to touch. */
export const TEST_DATABASE_NAME = 'taskflow_test'

const DEFAULT_TEST_URI = 'mongodb://127.0.0.1:27017/taskflow_test'

/**
 * Resolve the MongoDB URI the tests may use, refusing anything that does not
 * point at the dedicated test database. This is a hard safety guard: it must
 * be impossible for the test suite to modify or drop development data.
 *
 * The URI itself is never included in error messages — it may contain
 * credentials.
 */
export function resolveTestDatabaseUri(): string {
  // An empty or whitespace-only variable counts as "unset".
  const configured = process.env.MONGODB_TEST_URI?.trim()
  const uri = configured || DEFAULT_TEST_URI

  let parsed: URL
  try {
    parsed = new URL(uri)
  } catch {
    throw new Error('MONGODB_TEST_URI is not a valid MongoDB connection URI')
  }

  if (parsed.protocol !== 'mongodb:' && parsed.protocol !== 'mongodb+srv:') {
    throw new Error('Test MongoDB URI must use the mongodb:// or mongodb+srv:// scheme')
  }

  const databaseName = parsed.pathname.replace(/^\//, '')
  if (databaseName !== TEST_DATABASE_NAME) {
    throw new Error(
      `Refusing to run tests against database "${databaseName || '(none)'}" — tests require a database named "${TEST_DATABASE_NAME}"`,
    )
  }

  return uri
}

/** Connect the shared mongoose connection to the verified test database. */
export async function connectTestDatabase(): Promise<void> {
  await mongoose.connect(resolveTestDatabaseUri(), { serverSelectionTimeoutMS: 5000 })

  // Ground truth: verify the database actually connected to, not just the URI.
  const connectedTo = mongoose.connection.db?.databaseName
  if (connectedTo !== TEST_DATABASE_NAME) {
    await mongoose.disconnect()
    throw new Error(`Connected to unexpected database "${connectedTo}" — refusing to run tests`)
  }
}

/** Disconnect when a test file finishes. */
export async function disconnectTestDatabase(): Promise<void> {
  await mongoose.disconnect()
}

/**
 * Delete all documents from a collection — only after re-checking that the
 * live connection still points at the test database.
 */
export async function clearCollection(name: string): Promise<void> {
  const db = mongoose.connection.db
  if (!db || db.databaseName !== TEST_DATABASE_NAME) {
    throw new Error('Refusing to clear a collection outside the test database')
  }
  await db.collection(name).deleteMany({})
}
