import assert from 'node:assert/strict'

// Local browser regressions; fixtures never reach production.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright')
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const plan = {
  id: 'pricing-test', code: 'monthly', name: 'Paket uji', durationMonths: 1,
  price: 50000, normalPrice: null, highlight: false, benefits: ['Fitur uji'],
}
const baseUrl = process.env.PRICING_TEST_URL || 'http://127.0.0.1:4187'
async function openPricing(handler) {
  await page.unrouteAll({ behavior: 'wait' })
  await page.route('**/api/public/plans', handler)
  await page.goto(baseUrl)
}
try {
  await openPricing((route) => route.fulfill({ json: [plan] }))
  const pricing = page.locator('#harga')
  await pricing.getByRole('heading', { name: plan.name }).waitFor()
  const cta = pricing.getByRole('link', { name: 'Mulai gratis 30 hari', exact: true })
  assert.equal(await cta.count(), 1, 'Pricing CTA must describe free trial, not package selection')
  assert.equal(await cta.getAttribute('href'), '/daftar')
  assert.match(await pricing.innerText(), /Pilih paket setelah login\./)
  console.log('ok - pricing CTA preserves trial-first signup and explains package selection')

  let attempts = 0
  let recovering = false
  let releaseRetry
  const retryReady = new Promise((resolve) => { releaseRetry = resolve })
  await openPricing(async (route) => {
    attempts += 1
    if (!recovering) return route.fulfill({ status: 503, json: { message: 'Unavailable' } })
    await retryReady
    return route.fulfill({ json: [plan] })
  })
  const retry = pricing.getByRole('button', { name: 'Coba lagi', exact: true })
  await retry.waitFor({ timeout: 5000 })
  assert.equal(await pricing.getByRole('heading', { name: 'Satu paket, semua fitur terbuka' }).count(), 1)
  assert.doesNotMatch(await pricing.innerText(), /Rp\s*\d/)
  const initialAttempts = attempts
  recovering = true
  await retry.click()
  await pricing.getByRole('status').filter({ hasText: 'Memuat harga paket' }).waitFor()
  assert.equal(await retry.count(), 0, 'Retry cannot be submitted again while loading')
  releaseRetry()
  await pricing.getByRole('heading', { name: plan.name }).waitFor()
  assert.ok(attempts > initialAttempts)
  console.log('ok - API failure retains heading and anchor, retries without fake prices or duplicate submission')

  await openPricing((route) => route.fulfill({ json: [] }))
  await retry.waitFor()
  assert.match(await pricing.innerText(), /Harga paket belum tersedia/)
  assert.doesNotMatch(await pricing.innerText(), /Rp\s*\d/)
  console.log('ok - empty catalog retains recovery without invented prices')

  await openPricing((route) => route.fulfill({ json: [plan] }))
  await pricing.getByRole('heading', { name: plan.name }).waitFor()
  for (const text of ['per paket, sekali bayar', 'Semua paket membuka booking & invoice tanpa batas selama masa aktif.']) {
    assert.equal(await pricing.getByText(text, { exact: true }).evaluate((el) => getComputedStyle(el).fontSize), '14px')
  }
  console.log('ok - pricing secondary details render at 14px')
} finally {
  await browser.close()
}
