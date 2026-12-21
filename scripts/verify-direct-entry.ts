import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const base = 'http://127.0.0.1:5173'
const command = process.argv[2]

async function doctor(): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${base}/`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`doctor: ${base}/ did not answer. ${message}`)
    console.error('Start it with: npm run dev:verify')
    process.exit(1)
  }
  if (!response.ok) {
    console.error(`doctor: ${base}/ returned ${response.status}`)
    process.exit(1)
  }
  const html = await response.text()
  if (!html.includes('<title>Mira Cosmic River</title>')) {
    console.error(`doctor: ${base}/ is not Mira Cosmic River`)
    process.exit(1)
  }
  console.log(`doctor ok ${base}/`)
}

async function directEntry(): Promise<void> {
  await doctor()
  const browser = await chromium.launch()
  const page = await browser.newPage()
  try {
    await page.addInitScript(() => {
      localStorage.setItem('mira:seen-opening', '1')
    })
    await page.goto(`${base}/?quality=low`, { waitUntil: 'domcontentloaded' })
    await page.getByTestId('explore-ui').waitFor({ state: 'visible', timeout: 20000 })
    await page.getByTestId('loading').waitFor({ state: 'detached', timeout: 20000 })
    if ((await page.getByTestId('look-myself').count()) !== 0) {
      throw new Error('direct entry still shows 我自己看')
    }
    const closing = page.getByTestId('lower-edge-closing-line')
    await closing.waitFor({ state: 'visible', timeout: 20000 })
    const text = await closing.innerText()
    if (!text.includes('在宇宙的尽头，我们依然相伴。')) {
      throw new Error(`closing line was ${JSON.stringify(text)}`)
    }
    mkdirSync('test-results/verify', { recursive: true })
    const shot = 'test-results/verify/direct-entry.png'
    await page.screenshot({ path: shot })
    console.log(`direct entry ok ${shot}`)
  } finally {
    await browser.close()
  }
}

if (command === 'doctor') {
  await doctor()
} else if (command === 'direct-entry') {
  await directEntry()
} else {
  console.error('usage: node --experimental-strip-types scripts/verify-direct-entry.ts doctor|direct-entry')
  process.exit(1)
}
