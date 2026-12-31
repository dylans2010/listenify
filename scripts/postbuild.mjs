import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const pages = new URL('../docs/', import.meta.url)
const html = readFileSync(new URL('index.html', pages), 'utf8')
const portal = html
  .replaceAll('"./assets/', '"../assets/')
  .replace(/<title>.*?<\/title>/, '<title>Purchase code | Listenify</title>')
  .replace(/<meta name="description"[^>]+>/, '<meta name="description" content="Redeem your Listenify purchase in the app." />')
  .replace(/<link rel="canonical"[^>]+>\s*/g, '')
  .replace(/<meta (?:property="og:|name="twitter:)[^>]+>\s*/g, '')
  .replace('<h1>Listenify</h1>', '<h1>Listenify purchase code</h1>')
  .replace('<p>A local music player for iPhone, iPad and Mac.</p>', '<p>Enable JavaScript to open your purchase link.</p>')

mkdirSync(new URL('purchase-code/', pages), { recursive: true })
writeFileSync(new URL('purchase-code/index.html', pages), portal)
console.log('postbuild: wrote docs/purchase-code/index.html')
