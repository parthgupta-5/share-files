import { randomInt, randomUUID } from 'node:crypto'
import { config, slotCount } from '../config.js'
import { Transfer } from '../models/transfer.js'
import { filename, hash, HttpError, newCode, newToken } from '../utils/http.js'

export async function reserve(input: { filename: string, mime: string, size: number }, generateCode = newCode) {
  const token = newToken()
  const occupied = new Set(await Transfer.distinct('slot'))
  const free = Array.from({ length: slotCount }, (_, index) => index).filter(slot => !occupied.has(slot))
  for (let attempt = 0; free.length && attempt < 32; attempt++) {
    const index = randomInt(free.length)
    try {
      const transfer = await Transfer.create({
        ...input, filename: filename(input.filename), slot: free[index], code: generateCode(),
        _id: randomUUID(), storageKey: 'transfers/' + randomUUID(), ownerHash: hash(token),
        status: 'pending', expiresAt: new Date(Date.now() + 10 * 60_000)
      })
      return { id: transfer.id as string, ownerToken: token }
    } catch (error) {
      const duplicate = error as { code?: number, keyPattern?: { slot?: number } }
      if (duplicate.code !== 11000) throw error
      if (duplicate.keyPattern?.slot) free.splice(index, 1)
    }
  }
  throw new HttpError(503, 'All transfer slots are in use. Please try again later.')
}
export const lifetimeMs = config.TRANSFER_TTL_MINUTES * 60_000
export const live = () => ({ expiresAt: { $gt: new Date() } })
