import type { RequestHandler } from 'express'
import session from 'express-session'
import MongoStore from 'connect-mongo'
import mongoose from 'mongoose'
import type { AppConfig } from '../config.js'

/** Cookie max-age: 7 days, in milliseconds. */
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Build the session middleware for the application.
 *
 * Cookie: signed, HTTP-only, SameSite=Lax, 7-day lifetime, Secure only in
 * production. Resave and saveUninitialized are disabled so untouched
 * requests never write to the store.
 *
 * Storage: a connect-mongo store that REUSES the existing mongoose
 * connection (`mongoose.connection.getClient()`). It never receives the
 * MongoDB URI and never opens a connection of its own — sessions live in
 * whichever database mongoose is connected to (taskflow_test in tests).
 *
 * Precondition: the mongoose connection must already be established.
 * `server.ts` connects before calling createApp, and the test helpers
 * connect before building any app, so both call sites satisfy this.
 */
export function createSessionMiddleware(config: AppConfig): RequestHandler {
  return session({
    name: 'taskflow.sid',
    secret: config.sessionSecret,
    store: MongoStore.create({
      clientPromise: Promise.resolve(mongoose.connection.getClient()),
      collectionName: 'sessions',
    }),
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SEVEN_DAYS_MS,
    },
  })
}
