import { after, afterEach, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import type { AddressInfo } from 'node:net'
import mongoose from 'mongoose'
import { localServices } from '../scripts/local-services.mjs'

let stop: () => Promise<void>
let server: Server
let base: string
let app: typeof import('../server/src/app.js')
let model: typeof import('../server/src/models/transfer.js')
let service: typeof import('../server/src/services/transfers.js')
let store: typeof import('../server/src/services/storage.js')
let sweeper: typeof import('../server/src/services/cleanup.js')
before(async () => {
  process.env.CLEANUP_TOKEN = 'local-integration-test-only-credential'
  stop = await localServices()
  ;[app, model, service, store, sweeper] = await Promise.all([import('../server/src/app.js'), import('../server/src/models/transfer.js'),
    import('../server/src/services/transfers.js'), import('../server/src/services/storage.js'), import('../server/src/services/cleanup.js')])
  await mongoose.connect(process.env.MONGODB_URI!)
  await model.Transfer.init()
})
beforeEach(async () => {
  server = app.makeApp().listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/transfers'
})
afterEach(async () => {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
  await model.Transfer.deleteMany({})
})
after(async () => { await mongoose.disconnect(); await stop() })
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const meta = (size = 3, filename = 'note.txt', mime = 'text/plain') => ({ size, filename, mime })
const json = (data: object) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
async function pending(size = 3, filename = 'note.txt', mime = 'text/plain') {
  const response = await fetch(base, json(meta(size, filename, mime)))
  assert.equal(response.status, 201)
  const { id, ownerToken } = await response.json()
  return { id, headers: { authorization: 'Bearer ' + ownerToken } }
}
async function send(data: Buffer, name = 'note.txt', mime = 'text/plain') {
  const row = await pending(data.length, name, mime)
  const put = await fetch(base + '/' + row.id + '/content', { method: 'PUT', headers: { ...row.headers, 'content-type': 'application/octet-stream' }, body: new Uint8Array(data) })
  assert.equal(put.status, 204, await put.text())
  const complete = await fetch(base + '/' + row.id + '/complete', { method: 'POST', headers: row.headers })
  assert.equal(complete.status, 200)
  return { ...row, ...await complete.json() as { code: string, expiresAt: string } }
}
const take = (code: string) => fetch(base + '/code/' + code + '/download', { method: 'POST' })

for (const [name, mime] of [['page.pdf', 'application/pdf'], ['pixel.png', 'image/png'], ['archive.zip', 'application/zip'], ['note.txt', 'text/plain']]) {
  test(name + ' round-trips twice with matching SHA-256 and safe metadata', async () => {
    const bytes = await readFile('tests/fixtures/' + name)
    const active = await send(bytes, name, mime)
    assert.match(active.code, /^\d{6}$/)
    assert.ok(Math.abs(Date.parse(active.expiresAt) - Date.now() - 1_800_000) < 3000)
    assert.deepEqual(await (await fetch(base + '/code/' + active.code)).json(), { ...meta(bytes.length, name, mime), expiresAt: active.expiresAt })
    for (let i = 0; i < 2; i++) {
      const res = await take(active.code)
      assert.equal(res.status, 200); assert.match(res.headers.get('content-disposition')!, /^attachment/)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
      assert.equal(digest(Buffer.from(await res.arrayBuffer())), digest(bytes))
    }
    assert.equal((await model.Transfer.findById(active.id))?.downloadCount, 2)
  })
}
test('50 MB boundary streams intact and one extra byte is rejected', async () => {
  const bytes = Buffer.alloc(50_000_000, 0x5c)
  const active = await send(bytes)
  assert.equal(digest(Buffer.from(await (await take(active.code)).arrayBuffer())), digest(bytes))
  assert.equal((await fetch(base, json(meta(bytes.length + 1)))).status, 413)
})
test('empty files and unsafe path characters are handled', async () => {
  const active = await send(Buffer.alloc(0), '../part\\report\r\n".txt')
  assert.equal((await (await fetch(base + '/code/' + active.code)).json()).filename, 'report_.txt')
  assert.equal((await (await take(active.code)).arrayBuffer()).byteLength, 0)
})
test('pending and incomplete uploads cannot activate or download', async () => {
  const row = await pending()
  const db = (await model.Transfer.findById(row.id))!
  assert.equal((await take(db.code)).status, 404)
  assert.equal((await fetch(base + '/' + row.id + '/complete', { method: 'POST', headers: row.headers })).status, 404)
  assert.equal((await fetch(base + '/' + row.id + '/content', { method: 'PUT', headers: { ...row.headers, 'content-type': 'application/octet-stream' }, body: 'ab' })).status, 409)
})
test('only the owner can cancel and issued codes stop working immediately', async () => {
  const active = await send(Buffer.from('abc'))
  const url = base + '/' + active.id
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 401)
  assert.equal((await fetch(url, { method: 'DELETE', headers: { authorization: 'Bearer ' + 'x'.repeat(43) } })).status, 404)
  assert.equal((await take(active.code)).status, 200)
  assert.equal((await fetch(url, { method: 'DELETE', headers: active.headers })).status, 204)
  assert.equal((await take(active.code)).status, 404)
  assert.equal((await fetch(base + '/code/' + active.code)).status, 404)
})
test('expiry blocks both routes before cleanup, retries failed deletion, and releases quota', async t => {
  const row = await send(Buffer.from('abc'))
  const db = (await model.Transfer.findByIdAndUpdate(row.id, { expiresAt: new Date(0) }))!
  assert.equal((await take(row.code)).status, 404)
  assert.equal((await fetch(base + '/code/' + row.code)).status, 404)
  const fail = t.mock.method(store.storage, 'remove', async () => { throw new Error('fixture outage') })
  await sweeper.cleanup()
  assert.equal((await model.Transfer.findById(row.id))?.status, 'retired')
  assert.equal(await store.storage.size(db.storageKey), 3)
  fail.mock.restore()
  await model.Transfer.updateOne({ _id: row.id }, { safeDeleteAt: new Date(0) })
  await sweeper.cleanup()
  assert.equal(await model.Transfer.countDocuments(), 0)
  await assert.rejects(store.storage.size(db.storageKey))
})
test('database unique index resolves a forced code collision', async () => {
  await service.reserve(meta(), () => '000123')
  const sequence = ['000123', '045678']
  const b = await service.reserve(meta(), () => sequence.shift()!)
  assert.equal((await model.Transfer.findById(b.id))?.code, '045678')
})
test('simultaneous uploads keep distinct files and quota slots', async () => {
  const files = await Promise.all(Array.from({ length: 6 }, (_, i) => send(Buffer.from('unique-' + i))))
  assert.equal(new Set(files.map(f => f.code)).size, 6)
  await Promise.all(files.map(async (f, i) => assert.equal(await (await take(f.code)).text(), 'unique-' + i)))
})
test('concurrent reservations cannot exceed the storage budget', async () => {
  const batch = await Promise.allSettled(Array.from({ length: 25 }, () => service.reserve(meta())))
  assert.equal(batch.filter(r => r.status === 'fulfilled').length, 20)
  assert.equal(await model.Transfer.countDocuments(), 20)
})
test('aborted upload stays unavailable and a fresh attempt succeeds', async () => {
  const row = await pending(10000)
  const req = request(base + '/' + row.id + '/content', { method: 'PUT', headers: { ...row.headers, 'content-length': '10000', 'content-type': 'application/octet-stream' } })
  req.on('error', () => {})
  req.write('partial')
  for (let i = 0; i < 100 && (await model.Transfer.findById(row.id))?.status === 'pending'; i++) await delay(10)
  req.destroy()
  for (let i = 0; i < 100 && (await model.Transfer.findById(row.id))?.status === 'uploading'; i++) await delay(10)
  const rec = (await model.Transfer.findById(row.id))!
  assert.equal(rec.status, 'retired')
  assert.equal((await take(rec.code)).status, 404)
  assert.equal(await (await take((await send(Buffer.from('retry'))).code)).text(), 'retry')
})
test('lookup and download share a guessing budget', async () => {
  for (let i = 0; i < 10; i++) {
    assert.equal((await fetch(base + '/code/000000')).status, 404)
    // Use GET twice to reserve the stricter download allowance for the final request.
    assert.equal((await fetch(base + '/code/000000')).status, 404)
  }
  const blocked = await take('000000')
  assert.equal(blocked.status, 429); assert.ok(blocked.headers.get('retry-after'))
})
test('upload creation and repeated downloads have independent limits', async () => {
  const row = await send(Buffer.from('abc'))
  for (let i = 0; i < 8; i++) assert.equal((await take(row.code)).status, 200)
  assert.equal((await take(row.code)).status, 429)
  for (let i = 1; i < 12; i++) await pending()
  assert.equal((await fetch(base, json(meta()))).status, 429)
})
test('invalid code, malformed JSON, large metadata, foreign origin, and missing routes', async () => {
  assert.equal((await fetch(base + '/code/abc')).status, 400)
  assert.equal((await fetch(base, { ...json({}), body: '{' })).status, 400)
  assert.equal((await fetch(base, json({ filename: 'x'.repeat(9000) }))).status, 413)
  assert.equal((await fetch(base, { ...json(meta()), headers: { origin: 'https://foreign.example' } })).status, 403)
  assert.equal((await fetch(base + '/unknown')).status, 404)
})
test('completion retries preserve the same code and expiry', async () => {
  const active = await send(Buffer.from('repeat'))
  const again = await fetch(base + '/' + active.id + '/complete', { method: 'POST', headers: active.headers })
  assert.deepEqual(await again.json(), { code: active.code, expiresAt: active.expiresAt })
})
test('abandoned reservations expire and release their quota', async () => {
  const row = await pending()
  await model.Transfer.updateOne({ _id: row.id }, { expiresAt: new Date(0) })
  await sweeper.cleanup()
  assert.equal(await model.Transfer.findById(row.id), null)
})
test('verification failure retires the transfer without publishing its code', async t => {
  const row = await pending()
  const put = await fetch(base + '/' + row.id + '/content', { method: 'PUT', headers: { ...row.headers, 'content-type': 'application/octet-stream' }, body: 'abc' })
  assert.equal(put.status, 204)
  t.mock.method(store.storage, 'size', async () => 2)
  assert.equal((await fetch(base + '/' + row.id + '/complete', { method: 'POST', headers: row.headers })).status, 409)
  const record = (await model.Transfer.findById(row.id))!
  assert.equal(record.status, 'retired'); assert.equal((await take(record.code)).status, 404)
})
test('scheduled cleanup requires the configured bearer token', async () => {
  const row = await pending()
  await model.Transfer.updateOne({ _id: row.id }, { expiresAt: new Date(0) })
  const endpoint = base.replace('/transfers', '/cleanup')
  assert.equal((await fetch(endpoint, { method: 'POST' })).status, 404)
  assert.equal(await model.Transfer.countDocuments(), 1)
  assert.equal((await fetch(endpoint, { method: 'POST', headers: { authorization: 'Bearer ' + process.env.CLEANUP_TOKEN } })).status, 204)
  assert.equal(await model.Transfer.countDocuments(), 0)
})
