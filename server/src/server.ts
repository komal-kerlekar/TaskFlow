import { createApp } from './app.js'
import { loadConfig } from './config.js'

// 1. Load + validate configuration — exits with a clear message if invalid.
const config = loadConfig()

// 2. Build the Express application.
const app = createApp(config)

// 3. Start listening for HTTP requests.
app.listen(config.port, () => {
  console.log(`[server] listening on http://localhost:${config.port} (${config.nodeEnv})`)
})
