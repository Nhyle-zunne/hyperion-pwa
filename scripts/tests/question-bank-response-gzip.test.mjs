import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../../supabase/functions/question-bank/index.ts', import.meta.url), 'utf8')
const start = source.indexOf('const corsHeaders = {')
const end = source.indexOf('\nfunction deriveKeyBytes()', start)
assert.ok(start >= 0 && end > start, 'Question-bank response helper exists')

const responseHelper = source.slice(start, end)
  .replace('function headers(req: Request)', 'function headers(req)')
  .replace('function json(req: Request, body: unknown, status = 200)', 'function json(req, body, status = 200)')
const json = runInNewContext(`${responseHelper}\njson`, {
  Headers, Request, Response, Blob, TextEncoder, CompressionStream
})

test('question-bank gzip response decodes to the same JSON for a normal browser Accept-Encoding header', async () => {
  const body = { questions: Array.from({ length: 100 }, (_, i) => ({ id: `Q-${i}`, text: 'A representative question with repeated data.' })) }
  const response = json(new Request('https://hyperionmaritime.org', {
    headers: { 'Accept-Encoding': 'gzip, deflate, br' }
  }), body)

  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Content-Encoding'), 'gzip')
  const decoded = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
  assert.deepEqual(decoded, body)
})

test('question-bank leaves unsupported encodings and small payloads unchanged', async () => {
  const body = { count: 2 }
  for (const acceptEncoding of ['br', 'gzip, deflate']) {
    const response = json(new Request('https://hyperionmaritime.org', {
      headers: { 'Accept-Encoding': acceptEncoding }
    }), body)
    assert.equal(response.headers.get('Content-Encoding'), null)
    assert.deepEqual(await response.json(), body)
  }
})
