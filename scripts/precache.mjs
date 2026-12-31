// After the build: list every hashed asset in dist/ and bake it into the service worker so all pages work offline.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const files = readdirSync('dist/assets').map(f => `assets/${f}`)
const sw = readFileSync('dist/sw.js', 'utf8')
  .replace("'__BUILD__'", `'${Date.now()}'`)
  .replace('[/*ASSETS*/]', JSON.stringify(files))
writeFileSync('dist/sw.js', sw)
console.log(`Precached ${files.length} assets`)
