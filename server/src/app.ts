import { timingSafeEqual } from 'node:crypto'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import mongoose from 'mongoose'
import { config } from './config.js'
import { errors } from './middleware/errors.js'
import { transferRoutes, limit } from './routes/transfers.js'
import { cleanup } from './services/cleanup.js'
import { hash, HttpError } from './utils/http.js'

export function makeApp() {
  const app = express()
  app.set('trust proxy', config.TRUST_PROXY_HOPS)
  app.set('etag', false)
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
  app.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  app.use(cors({
    origin(origin, cb) { if (origin && origin !== config.CLIENT_ORIGIN) cb(new HttpError(403, 'Origin unavailable.'))
      else cb(null, origin || false) },
    methods: ['GET', 'POST', 'PUT', 'DELETE'], allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600
  }))
  app.get('/api/health', (_req, res) => {
    const ready = mongoose.connection.readyState === 1
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' })
  })
  app.post('/api/cleanup', limit(4, 60_000), async (req, res) => {
    const expected = config.CLEANUP_TOKEN
    if (!expected || !timingSafeEqual(Buffer.from(hash(req.get('Authorization') || '')), Buffer.from(hash('Bearer ' + expected)))) {
      throw new HttpError(404, 'Route unavailable.')
    }
    await cleanup()
    res.sendStatus(204)
  })
  app.get('/api/config', (_req, res) => res.json({ maxBytes: config.MAX_FILE_BYTES, ttlMinutes: config.TRANSFER_TTL_MINUTES }))
  app.use('/api/transfers', limit(120, 60_000), express.json({ limit: '4kb' }), transferRoutes())
  app.use((_req, res) => res.status(404).json({ error: 'Route unavailable.' }))
  app.use(errors)
  return app
}
