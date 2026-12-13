import type { ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import { HttpError } from '../utils/http.js'

export const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  void _next
  if (res.headersSent || res.destroyed) { res.destroy(); return }
  if (err instanceof HttpError) { res.status(err.status).json({ error: err.message }); return }
  if (err instanceof ZodError || err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Check the file details or enter a six-digit code.' }); return
  }
  if (err.type === 'entity.too.large') { res.status(413).json({ error: 'Request is too large.' }); return }
  console.error('Transfer service request failed')
  res.status(503).json({ error: 'The service is temporarily unavailable. Please try again.' })
}
