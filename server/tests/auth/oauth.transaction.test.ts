import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  OAUTH_TRANSACTION_TTL_MS,
  consumeOAuthTransaction,
  createOAuthTransaction,
  isTransactionExpired,
  resolveTransactionPurpose,
  type OAuthTransaction,
  type OAuthTransactionStore,
} from '../../src/modules/auth/oauth.transaction.js'

/**
 * OAuth transaction lifecycle (Milestone 4.2) — pure unit tests, no HTTP,
 * no database, no network. The callback route depends on three guarantees
 * verified here: the PKCE challenge really is S256(verifier), a matching
 * state consumes the transaction exactly once, and expiry/state mismatch
 * behave differently (expiry clears, mismatch keeps).
 */

function createStore(transaction?: OAuthTransaction): OAuthTransactionStore {
  return transaction === undefined ? {} : { oauth: transaction }
}

async function freshTransaction(now = Date.now()): Promise<OAuthTransaction> {
  return createOAuthTransaction(now)
}

describe('createOAuthTransaction', () => {
  it('generates all four secrets and records the provided timestamp', async () => {
    const now = 1_700_000_000_000
    const transaction = await freshTransaction(now)

    expect(transaction.state).not.toBe('')
    expect(transaction.nonce).not.toBe('')
    expect(transaction.codeVerifier).not.toBe('')
    expect(transaction.codeChallenge).not.toBe('')
    expect(transaction.createdAt).toBe(now)
  })

  it('derives the code challenge as S256 of the code verifier (PKCE correctness)', async () => {
    const transaction = await freshTransaction()

    const expected = createHash('sha256').update(transaction.codeVerifier).digest('base64url')
    expect(transaction.codeChallenge).toBe(expected)
  })

  it('generates unique values on every call', async () => {
    const first = await freshTransaction()
    const second = await freshTransaction()

    expect(first.state).not.toBe(second.state)
    expect(first.nonce).not.toBe(second.nonce)
    expect(first.codeVerifier).not.toBe(second.codeVerifier)
  })
})

describe('consumeOAuthTransaction', () => {
  it('consumes a matching transaction exactly once and clears the store', async () => {
    const transaction = await freshTransaction()
    const store = createStore(transaction)

    const consumed = consumeOAuthTransaction(store, transaction.state, Date.now())

    expect(consumed).toEqual(transaction)
    expect(store.oauth).toBeUndefined()

    // Replay finds nothing — one-time gate.
    const replay = consumeOAuthTransaction(store, transaction.state, Date.now())
    expect(replay).toBeNull()
    expect(store.oauth).toBeUndefined()
  })

  it('keeps the transaction on a state mismatch so a later callback can still win', async () => {
    const transaction = await freshTransaction()
    const store = createStore(transaction)

    const mismatched = consumeOAuthTransaction(store, 'a'.repeat(transaction.state.length), Date.now())

    expect(mismatched).toBeNull()
    expect(store.oauth).toEqual(transaction)

    // The legitimate callback with the real state still succeeds.
    const consumed = consumeOAuthTransaction(store, transaction.state, Date.now())
    expect(consumed).toEqual(transaction)
  })

  it('keeps the transaction when the callback carries no state at all', async () => {
    const transaction = await freshTransaction()
    const store = createStore(transaction)

    expect(consumeOAuthTransaction(store, undefined, Date.now())).toBeNull()
    expect(store.oauth).toEqual(transaction)
  })

  it('rejects a different-length state without throwing (length-guarded compare)', async () => {
    const transaction = await freshTransaction()
    const store = createStore(transaction)

    expect(consumeOAuthTransaction(store, 'short', Date.now())).toBeNull()
    expect(consumeOAuthTransaction(store, transaction.state + 'x', Date.now())).toBeNull()
    expect(store.oauth).toEqual(transaction)
  })

  it('returns null when no transaction was ever started', () => {
    const store = createStore()

    expect(consumeOAuthTransaction(store, 'any-state', Date.now())).toBeNull()
    expect(store.oauth).toBeUndefined()
  })

  it('expires a transaction older than the 10-minute TTL and clears it', async () => {
    const createdAt = 1_700_000_000_000
    const transaction = await freshTransaction(createdAt)
    const store = createStore(transaction)

    const justPastTtl = createdAt + OAUTH_TRANSACTION_TTL_MS + 1
    const consumed = consumeOAuthTransaction(store, transaction.state, justPastTtl)

    expect(consumed).toBeNull()
    expect(store.oauth).toBeUndefined()
  })

  it('accepts a transaction exactly at the TTL boundary (expiry is strictly greater)', async () => {
    const createdAt = 1_700_000_000_000
    const transaction = await freshTransaction(createdAt)
    const store = createStore(transaction)

    const consumed = consumeOAuthTransaction(store, transaction.state, createdAt + OAUTH_TRANSACTION_TTL_MS)

    expect(consumed).toEqual(transaction)
    expect(store.oauth).toBeUndefined()
  })

  it('uses the caller-supplied clock for expiry (deterministic, no Date.now inside)', async () => {
    const createdAt = 1_700_000_000_000
    const transaction = await freshTransaction(createdAt)

    expect(isTransactionExpired(transaction, createdAt)).toBe(false)
    expect(isTransactionExpired(transaction, createdAt + 1)).toBe(false)
    expect(isTransactionExpired(transaction, createdAt + OAUTH_TRANSACTION_TTL_MS)).toBe(false)
    expect(isTransactionExpired(transaction, createdAt + OAUTH_TRANSACTION_TTL_MS + 1)).toBe(true)
  })
})

describe('OAUTH_TRANSACTION_TTL_MS', () => {
  it('is 10 minutes as approved', () => {
    expect(OAUTH_TRANSACTION_TTL_MS).toBe(10 * 60 * 1000)
  })
})

// --- Milestone 4.3: purpose and user binding ---

describe('createOAuthTransaction — purpose binding', () => {
  it('defaults to the sign-in purpose with no user binding (M4.2 compatibility)', async () => {
    const transaction = await createOAuthTransaction(1_700_000_000_000)

    expect(transaction.purpose).toBe('sign-in')
    expect(transaction.userId).toBeUndefined()
  })

  it('stores the link purpose and the bound user id when provided', async () => {
    const transaction = await createOAuthTransaction(1_700_000_000_000, 'link', 'user-123')

    expect(transaction.purpose).toBe('link')
    expect(transaction.userId).toBe('user-123')
  })

  it('keeps PKCE correctness for a link transaction', async () => {
    const transaction = await createOAuthTransaction(Date.now(), 'link', 'user-123')

    const expected = createHash('sha256').update(transaction.codeVerifier).digest('base64url')
    expect(transaction.codeChallenge).toBe(expected)
    expect(transaction.state).not.toBe('')
    expect(transaction.nonce).not.toBe('')
  })
})

describe('resolveTransactionPurpose', () => {
  it('treats a transaction without a purpose as sign-in (M4.2 backward compatibility)', () => {
    expect(resolveTransactionPurpose({})).toBe('sign-in')
    expect(resolveTransactionPurpose({ purpose: undefined })).toBe('sign-in')
  })

  it('accepts the two known purposes verbatim', () => {
    expect(resolveTransactionPurpose({ purpose: 'sign-in' })).toBe('sign-in')
    expect(resolveTransactionPurpose({ purpose: 'link' })).toBe('link')
  })

  it('rejects unknown or malformed purposes', () => {
    expect(resolveTransactionPurpose({ purpose: '' })).toBeNull()
    expect(resolveTransactionPurpose({ purpose: 'LINK' })).toBeNull()
    expect(resolveTransactionPurpose({ purpose: 'sign_in' })).toBeNull()
    expect(resolveTransactionPurpose({ purpose: 42 })).toBeNull()
    expect(resolveTransactionPurpose({ purpose: null })).toBeNull()
    expect(resolveTransactionPurpose({ purpose: {} })).toBeNull()
  })
})
