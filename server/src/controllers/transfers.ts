import type { Request, Response } from 'express'
import { pipeline } from 'node:stream/promises'
import disposition from 'content-disposition'
import { z } from 'zod'
import { config } from '../config.js'
import { Transfer } from '../models/transfer.js'
import { storage } from '../services/storage.js'
import { live, lifetimeMs, reserve } from '../services/transfers.js'
import { HttpError, owner, unavailable } from '../utils/http.js'

const metadata = z.object({ filename: z.string().trim().min(1).max(255), size: z.number().int().nonnegative(),
  mime: z.string().max(127).regex(/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i).default('application/octet-stream') }).strict()
const codeParam = z.string().regex(/^\d{6}$/)
export async function create(req: Request, res: Response) {
  const input = metadata.parse(req.body)
  if (input.size > config.MAX_FILE_BYTES) throw new HttpError(413, 'File exceeds the upload limit.')
  res.status(201).json(await reserve(input))
}
export async function upload(req: Request, res: Response) {
  const auth = owner(req)
  if (!req.is('application/octet-stream') && req.get('content-type') !== 'application/octet-stream') {
    throw new HttpError(415, 'Send the file as binary data.')
  }
  const length = req.get('content-length')
  if (length === undefined) throw new HttpError(411, 'File length is required.')
  if (Number(length) > config.MAX_FILE_BYTES) throw new HttpError(413, 'File exceeds the upload limit.')
  const row = await Transfer.findOneAndUpdate({ ...auth, ...live(), status: 'pending', size: Number(length) },
    { status: 'uploading', safeDeleteAt: new Date(Date.now() + 6 * 60_000) }, { returnDocument: 'after' })
  if (!row) throw new HttpError(409, 'Upload unavailable. Create a new transfer and try again.')
  const abort = new AbortController()
  const stop = () => abort.abort()
  const timer = setTimeout(stop, 5 * 60_000)
  req.once('aborted', stop)
  try {
    await storage.put(row.storageKey, req, row.size, abort.signal)
    const saved = await Transfer.updateOne({ ...auth, ...live(), status: 'uploading' },
      { status: 'uploaded', safeDeleteAt: new Date() })
    if (!saved.modifiedCount) throw unavailable()
    res.sendStatus(204)
  } catch (error) {
    await Transfer.updateOne({ ...auth, status: 'uploading' }, { status: 'retired' })
    throw error
  } finally {
    clearTimeout(timer)
    req.off('aborted', stop)
  }
}
export async function complete(req: Request, res: Response) {
  const auth = owner(req)
  let row = await Transfer.findOne({ ...auth, ...live(), status: { $in: ['uploaded', 'active'] } })
  if (!row) throw unavailable()
  if (row.status === 'uploaded') {
    if (await storage.size(row.storageKey) !== row.size) {
      await Transfer.updateOne({ ...auth, status: 'uploaded' }, { status: 'retired' })
      throw new HttpError(409, 'File verification failed. Please upload again.')
    }
    await Transfer.updateOne({ ...auth, ...live(), status: 'uploaded' },
      { status: 'active', expiresAt: new Date(Date.now() + lifetimeMs) })
    row = await Transfer.findOne({ ...auth, ...live(), status: 'active' })
    if (!row) throw unavailable()
  }
  res.json({ code: row.code, expiresAt: row.expiresAt })
}
export async function find(req: Request, res: Response) {
  const row = await Transfer.findOne({ code: codeParam.parse(req.params.code ?? req.body?.code), status: 'active', ...live() })
    .select('filename mime size expiresAt -_id').lean()
  if (!row) throw unavailable()
  res.json(row)
}
export async function download(req: Request, res: Response) {
  const row = await Transfer.findOneAndUpdate({ code: codeParam.parse(req.params.code ?? req.body?.code), status: 'active', ...live() }, { $inc: { downloadCount: 1 } })
  if (!row) throw unavailable()
  const stream = await storage.open(row.storageKey)
  if (res.destroyed) { stream.destroy(); return }
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(row.size),
    'Content-Disposition': disposition(row.filename) })
  await pipeline(stream, res)
}
export async function cancel(req: Request, res: Response) {
  const row = await Transfer.findOneAndUpdate(owner(req), { status: 'retired' })
  if (!row) throw unavailable()
  res.sendStatus(204)
}
