// Disposable test infrastructure. Only the local launcher and test suite import this module.
import { createServer } from 'node:http'
import { mkdtemp, rm, stat, unlink } from 'node:fs/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MongoMemoryServer } from 'mongodb-memory-server'

export async function localServices() {
  const mongo = await MongoMemoryServer.create({ binary: { version: process.env.MONGOMS_VERSION || '8.0.16' } })
  const dir = await mkdtemp(join(tmpdir(), 'share-local-'))
  const objects = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const match = /^\/share-local\/transfers\/([a-f0-9-]{36})$/.exec(path)
    if (!match || !req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=local/')) { res.writeHead(403).end(); return }
    const file = join(dir, match[1])
    try {
      if (req.method === 'PUT') {
        await pipeline(req, createWriteStream(file))
        res.setHeader('ETag', '"local-object"')
      } else if (req.method === 'DELETE') {
        await unlink(file).catch(e => { if (e.code !== 'ENOENT') throw e })
        res.statusCode = 204
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        res.setHeader('Content-Length', (await stat(file)).size)
        if (req.method === 'GET') { await pipeline(createReadStream(file), res); return }
      } else { res.writeHead(405).end(); return }
      res.end()
    } catch (e) { if (!res.destroyed) res.writeHead(e.code === 'ENOENT' ? 404 : 500).end() }
  })
  await new Promise((resolve, reject) => objects.once('error', reject).listen(0, '127.0.0.1', resolve))
  Object.assign(process.env, { MONGODB_URI: mongo.getUri('share'), R2_ENDPOINT: 'http://127.0.0.1:' + objects.address().port,
    R2_BUCKET: 'share-local', R2_ACCESS_KEY_ID: 'local', R2_SECRET_ACCESS_KEY: 'local-fixture-only',
    CLIENT_ORIGIN: 'http://localhost:5173', TRUST_PROXY_HOPS: '0' })
  return async () => {
    objects.closeAllConnections()
    await new Promise(resolve => objects.close(resolve))
    await mongo.stop()
    await rm(dir, { recursive: true, force: true })
  }
}
