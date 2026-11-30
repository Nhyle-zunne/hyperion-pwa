import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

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
