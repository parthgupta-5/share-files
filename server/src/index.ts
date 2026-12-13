import mongoose from 'mongoose'
import { makeApp } from './app.js'
import { config } from './config.js'
import { Transfer } from './models/transfer.js'
import { cleanup } from './services/cleanup.js'

async function main() {
  await mongoose.connect(config.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 })
  await Transfer.init()
  let cleaning = false
  async function sweep() {
    if (cleaning) return
    cleaning = true
    try { await cleanup() } catch { console.error('Cleanup will retry') } finally { cleaning = false }
  }
  void sweep()
  const timer = setInterval(() => void sweep(), 60_000)
  const server = makeApp().listen(config.PORT, () => console.log('Share API listening on port', config.PORT))
  server.requestTimeout = 305_000
  function stop() {
    clearInterval(timer)
    server.close(() => { void mongoose.disconnect() })
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}
main().catch(() => { console.error('Startup failed. Check database connectivity and configuration.'); process.exitCode = 1 })
