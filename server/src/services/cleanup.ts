import { Transfer } from '../models/transfer.js'
import { storage } from './storage.js'

// Object deletion is idempotent. Keep the record and its quota reservation on failure.
export async function cleanup() {
  const now = new Date()
  await Transfer.updateMany({ status: { $ne: 'retired' }, expiresAt: { $lte: now } }, { status: 'retired' })
  const rows = await Transfer.find({ status: 'retired', safeDeleteAt: { $lte: now } }).limit(100).lean()
  for (const row of rows) {
    try {
      await storage.remove(row.storageKey)
      await Transfer.deleteOne({ _id: row._id, status: 'retired' })
    } catch {
      await Transfer.updateOne({ _id: row._id }, { safeDeleteAt: new Date(Date.now() + 60_000) })
      console.error('Storage cleanup deferred')
    }
  }
}
