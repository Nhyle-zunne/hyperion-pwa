import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createBankWorker } from '../../worker/index.ts'

const feedPath = new URL('../../public/botcake-products.json', import.meta.url)
const source = readFileSync(new URL('../../src/lib/supabase.ts', import.meta.url), 'utf8')
const priceRows = [...source.matchAll(/\{ code: '([^']+)', label: '([^']+)', trackLabel: '[^']+', weeklyPrice: (\d+), monthlyPrice: (\d+), annualPrice: (\d+), lifetimePrice: (\d+) \}/g)]
const pricesByLabel = new Map(priceRows.map(([, , label, week, month, year, life]) => [label, [Number(week), Number(month), Number(year), Number(life)]]))
const durationLabels = ['Weekly', 'Monthly', 'Annual', 'Lifetime']

test('public Botcake API feed groups five reviewer tracks into four selectable durations each', () => {
  assert.ok(existsSync(feedPath), 'public/botcake-products.json is missing')
  const feed = JSON.parse(readFileSync(feedPath, 'utf8'))
  assert.equal(pricesByLabel.size, 5, 'could not read all authoritative prices')
  assert.equal(feed.total, 5)
  assert.equal(feed.data.length, feed.total)

  const productIds = new Set()
  const variationIds = new Set()
  const seenLabels = new Set()

  for (const entry of feed.data) {
    const product = entry.product
    assert.equal(typeof product.name, 'string')
    assert.ok(product.name.length <= 45, `product title exceeds 45 characters: ${product.name}`)
    assert.ok(!product.name.includes('Hyperion Maritime Reviewer'), 'redundant product prefix')
    assert.ok(pricesByLabel.has(product.name), `unknown reviewer track: ${product.name}`)
    seenLabels.add(product.name)

    assert.match(product.id, /^HYP-[A-Z-]+$/)
    assert.equal(product.custom_id, product.id)
    assert.ok(!productIds.has(product.id), `duplicate product ID: ${product.id}`)
    productIds.add(product.id)
    assert.equal(product.permalink, 'https://hyperionmaritime.org/account')

    assert.deepEqual(product.product_attributes, [{ name: 'Duration', values: durationLabels, id: '' }])
    assert.equal(product.variations.length, 4)

    const expectedPrices = pricesByLabel.get(product.name)
    for (const [index, variation] of product.variations.entries()) {
      assert.equal(variation.api_variation_id, `${product.id}-${['WEEK', 'MONTH', 'YEAR', 'LIFE'][index]}`)
      assert.equal(variation.custom_id, variation.api_variation_id)
      assert.ok(!variationIds.has(variation.api_variation_id), `duplicate variant ID: ${variation.api_variation_id}`)
      variationIds.add(variation.api_variation_id)
      assert.deepEqual(variation.fields, [{ name: 'Duration', value: durationLabels[index], id: '' }])
      assert.equal(variation.retail_price, expectedPrices[index], `price mismatch: ${variation.api_variation_id}`)
      assert.ok(variation.retail_price > 0)
      assert.equal(variation.weight, 0)
      assert.deepEqual(variation.images, ['https://hyperionmaritime.org/pwa-512x512.png'])
      assert.equal(variation.permalink, product.permalink)
    }
  }

  assert.deepEqual(seenLabels, new Set(pricesByLabel.keys()))
  assert.equal(variationIds.size, 20)
  assert.ok(existsSync(new URL('../../public/pwa-512x512.png', import.meta.url)))
})

const fullFeed = JSON.parse(readFileSync(feedPath, 'utf8'))
const worker = createBankWorker(async () => { throw new Error('Botcake feed must not request external services') })
const env = { ASSETS: { fetch: async request => {
  assert.equal(new URL(request.url).pathname, '/botcake-products.json')
  return Response.json(fullFeed)
} } }
const requestFeed = async (query = '', method = 'GET') => worker(
  new Request(`https://hyperionmaritime.org/botcake-products.json${query}`, { method }), env
)

test('Botcake feed paginates whole products without separating their four variations', async () => {
  const expectedIds = fullFeed.data.map(entry => entry.product.id)
  const cases = [
    ['?page=1&pageSize=2', expectedIds.slice(0, 2)],
    ['?page=2&pageSize=2', expectedIds.slice(2, 4)],
    ['?page=3&pageSize=2', expectedIds.slice(4)],
    ['?page=4&pageSize=2', []],
    ['?page=2&pageSize=50', []],
    ['', expectedIds],
    ['?page=1&pageSize=50', expectedIds]
  ]
  for (const [query, ids] of cases) {
    const response = await requestFeed(query)
    assert.equal(response.status, 200, query)
    assert.match(response.headers.get('Content-Type') || '', /application\/json/)
    const feed = await response.json()
    assert.equal(feed.total, 5, query)
    assert.deepEqual(feed.data.map(entry => entry.product.id), ids, query)
    assert.ok(feed.data.every(entry => entry.product.variations.length === 4), query)
  }
})

test('Botcake feed rejects malformed pagination and non-GET requests', async () => {
  for (const query of ['?page=0', '?page=-1', '?page=1.5', '?page=abc', '?pageSize=0', '?pageSize=101', '?pageSize=nope']) {
    const response = await requestFeed(query)
    assert.equal(response.status, 400, query)
  }
  assert.equal((await requestFeed('', 'POST')).status, 405)
})

test('public Botcake feed permits cross-origin GET from the importer', async () => {
  const response = await worker(new Request(
    'https://hyperionmaritime.org/botcake-products.json?page=1&pageSize=50',
    { headers: { Origin: 'https://botcake.io' } }
  ), env)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*')
  assert.equal((await response.json()).total, 5)
})

test('public Botcake feed answers browser preflight requests', async () => {
  const response = await worker(new Request(
    'https://hyperionmaritime.org/botcake-products.json?page=1&pageSize=50',
    { method: 'OPTIONS', headers: {
      Origin: 'https://botcake.io',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'content-type'
    } }
  ), env)
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*')
  assert.match(response.headers.get('Access-Control-Allow-Methods') || '', /GET/)
  assert.equal(response.headers.get('Access-Control-Allow-Headers'), '*')
})

test('public Botcake feed supports HEAD checks without returning a body', async () => {
  const response = await worker(new Request(
    'https://hyperionmaritime.org/botcake-products.json?page=1&pageSize=50',
    { method: 'HEAD', headers: { Origin: 'https://botcake.io' } }
  ), env)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*')
  assert.equal(await response.text(), '')
})

test('Cloudflare runs the Worker before serving the static Botcake JSON', () => {
  const wrangler = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8')
  assert.match(wrangler, /run_worker_first\s*=\s*\[[^\]]*"\/botcake-products\.json"/)
})
