import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import * as controller from '../controllers/transfers.js'

export function limit(count: number, windowMs: number) {
  return rateLimit({ limit: count, windowMs, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: 'Too many attempts. Please wait before trying again.' } })
}
export function transferRoutes() {
  const router = Router()
  // Share the guessing budget across lookup and download, including misses.
  const codes = limit(20, 10 * 60_000)
  router.post('/', limit(12, 10 * 60_000), controller.create)
  router.put('/:id/content', limit(20, 10 * 60_000), controller.upload)
  router.post('/:id/complete', controller.complete)
  const downloads = limit(8, 60_000)
  router.post('/lookup', codes, controller.find)
  router.post('/download', codes, downloads, controller.download)
  router.get('/code/:code', codes, controller.find)
  router.post('/code/:code/download', codes, downloads, controller.download)
  router.delete('/:id', controller.cancel)
  return router
}
