import { Readable } from 'node:stream'
import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { config } from '../config.js'

const s3 = new S3Client({
  region: 'auto', endpoint: config.R2_ENDPOINT, forcePathStyle: true,
  credentials: { accessKeyId: config.R2_ACCESS_KEY_ID, secretAccessKey: config.R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED'
})
const location = (key: string) => ({ Bucket: config.R2_BUCKET, Key: key })
export const storage = {
  async put(key: string, body: Readable, length: number, signal: AbortSignal) {
    await s3.send(new PutObjectCommand({ ...location(key), ContentLength: length,
      ContentType: 'application/octet-stream', Body: length === 0 ? Buffer.alloc(0) : body }), { abortSignal: signal })
  },
  async size(key: string) {
    return (await s3.send(new HeadObjectCommand(location(key)))).ContentLength
  },
  async open(key: string) {
    const result = await s3.send(new GetObjectCommand(location(key)))
    return result.Body as Readable
  },
  async remove(key: string) { await s3.send(new DeleteObjectCommand(location(key))) }
}
