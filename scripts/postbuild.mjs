// Build the static /purchase-code/ route for GitHub Pages and other static hosts.
// Copies docs/index.html to docs/purchase-code/index.html and rewrites the
// relative asset URLs so direct navigation and refresh both work.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = process.cwd()
const source = join(root, 'docs', 'index.html')
const target = join(root, 'docs', 'purchase-code', 'index.html')

let html = readFileSync(source, 'utf8')
html = html.replaceAll('"./assets/', '"../assets/').replaceAll("'./assets/", "'../assets/")

mkdirSync(dirname(target), { recursive: true })
writeFileSync(target, html)

console.log('postbuild: wrote docs/purchase-code/index.html')
