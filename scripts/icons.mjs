// Renders the Aura-Up PNG icons from public/icons/aura-up.svg with the local Chromium.
// Usage: node scripts/icons.mjs   (CHROMIUM_PATH optional)
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const svg = readFileSync('public/icons/aura-up.svg', 'utf8')
// Maskable icons are cropped to a circle by the launcher: full-bleed background, mark inside the safe zone.
const maskable = svg.replace('rx="112"', 'rx="0"')
const targets = [['icon-192.png', 192, svg], ['icon-512.png', 512, svg], ['apple-touch-icon.png', 180, maskable], ['maskable-512.png', 512, maskable]]
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
for (const [name, size, source] of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source}`)
  await page.screenshot({ path: `public/icons/${name}`, omitBackground: true })
  await page.close()
}
await browser.close()
console.log('icons written')
