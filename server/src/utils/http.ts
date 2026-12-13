import { createHash, randomBytes, randomInt } from 'node:crypto'
import type { Request } from 'express'
import { z } from 'zod'

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}
export const unavailable = () => new HttpError(404, 'Transfer unavailable. Check the code or ask the sender for a new one.')
export const newCode = () => randomInt(1_000_000).toString().padStart(6, '0')
export const newToken = () => randomBytes(32).toString('base64url')
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export function owner(req: Request) {
  const token = /^Bearer ([\w-]{43})$/.exec(req.get('Authorization') ?? '')?.[1]
  if (!token) throw new HttpError(401, 'Sender authorization required.')
  return { _id: z.uuid().parse(req.params.id), ownerHash: hash(token) }
}
export function filename(input: string) {
  const leaf = input.normalize('NFC').split(/[\\/]/).pop() ?? ''
  const cleaned = Array.from(leaf).filter(ch => !/\p{C}/u.test(ch)).join('')
    .replace(/[<>:"|?*]/g, '_').trim().replace(/^[. ]+|[. ]+$/g, '')
  return cleaned || 'download'
}
