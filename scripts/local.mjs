import { createServer } from 'vite'
import mongoose from 'mongoose'
import { localServices } from './local-services.mjs'

const stopServices = await localServices()
const { makeApp } = await import('../server/src/app.ts')
const { Transfer } = await import('../server/src/models/transfer.ts')
const { cleanup } = await import('../server/src/services/cleanup.ts')
await mongoose.connect(process.env.MONGODB_URI)
await Transfer.init()
const api = makeApp().listen(4000, '127.0.0.1')
const vite = await createServer({ root: 'client', server: { port: 5173, strictPort: true } })
await vite.listen()
vite.printUrls()
console.log('Local session uses disposable MongoDB and a loopback object-storage fixture.')
const timer = setInterval(() => cleanup().catch(() => console.error('Cleanup will retry')), 60_000)
async function stop() {
  clearInterval(timer)
  await vite.close()
  api.closeAllConnections()
  await new Promise(resolve => api.close(resolve))
  await mongoose.disconnect()
  await stopServices()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
