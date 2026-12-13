import 'dotenv/config'
import { z } from 'zod'

const positive = z.coerce.number().int().positive()
const schema = z.object({
  PORT: positive.max(65535).default(4000),
  CLIENT_ORIGIN: z.url().default('http://localhost:5173').refine(s => new URL(s).origin === s, 'Use an exact origin without a trailing slash'),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//),
  R2_ENDPOINT: z.url(), R2_BUCKET: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1), R2_SECRET_ACCESS_KEY: z.string().min(1),
  MAX_FILE_BYTES: positive.max(100_000_000).default(50_000_000),
  TRANSFER_TTL_MINUTES: positive.max(1440).default(30),
  STORAGE_BUDGET_BYTES: positive.default(1_000_000_000),
  CLEANUP_TOKEN: z.string().min(32).optional(),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(1).default(0)
})
export const config = schema.parse(process.env)
export const slotCount = Math.min(1000, Math.floor(config.STORAGE_BUDGET_BYTES / config.MAX_FILE_BYTES))
if (slotCount < 1) throw new Error('Storage budget must allow at least one full-size transfer')
if (process.env.NODE_ENV === 'production' && [config.CLIENT_ORIGIN, config.R2_ENDPOINT].some(url => !url.startsWith('https://'))) {
  throw new Error('HTTPS is required in production')
}
