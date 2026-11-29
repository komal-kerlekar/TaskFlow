import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { connectDatabase, disconnectDatabase } from './db.js'

const config = loadConfig()

async function start(): Promise<void> {
  // 1. Connect to MongoDB FIRST — the server never accepts requests without it.
  try {
    await connectDatabase(config.mongodbUri, config.nodeEnv)
  } catch {
    // connectDatabase already printed a safe, non-sensitive message.
    process.exit(1)
  }

  // 2. Build the Express application and start listening.
  const app = createApp(config)
  const server = app.listen(config.port, () => {
    console.log(`[server] listening on http://localhost:${config.port} (${config.nodeEnv})`)
  })

  // 3. Graceful shutdown on termination signals.
  let shuttingDown = false
  const shutdown = (signal: string): void => {
    if (shuttingDown) {
      return // Ignore duplicate signals (e.g. Ctrl+C pressed twice).
    }
    shuttingDown = true
    console.log(`[server] ${signal} received — shutting down`)

    // Safety net: never hang forever if a connection refuses to close.
    const forceExit = setTimeout(() => {
      console.error('[server] Shutdown timed out after 10s — exiting forcefully')
      process.exit(1)
    }, 10_000)

    // Stop accepting new requests; existing ones get to finish.
    server.close((closeError) => {
      if (closeError) {
        console.error('[server] Error while closing the HTTP server')
      }
      // Close the database connection, then exit either way.
      disconnectDatabase()
        .catch(() => {
          console.error('[server] Error while closing the database connection')
        })
        .finally(() => {
          clearTimeout(forceExit)
          console.log('[server] Shutdown complete')
          process.exit(closeError ? 1 : 0)
        })
    })
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

void start()
