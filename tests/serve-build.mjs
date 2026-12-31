import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

const prefix = '/listenify/'
const root = resolve('docs')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
}

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')
  if (url.pathname === prefix + 'purchase-code') {
    response.writeHead(308, { Location: prefix + 'purchase-code/' + url.search }).end()
    return
  }
  if (url.pathname.startsWith(prefix)) {
    const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname
    const file = resolve(root, path.slice(prefix.length))
    if (file.startsWith(root + sep) && types[extname(file)]) {
      try {
        const content = await readFile(file)
        response.writeHead(200, { 'Content-Type': types[extname(file)] })
        response.end(content)
        return
      } catch (error) {
        if (error.code !== 'ENOENT') {
          response.writeHead(500).end()
          return
        }
      }
    }
  }
  response.writeHead(404).end()
}).listen(Number(process.env.LISTENIFY_TEST_PORT ?? 4273), '127.0.0.1')
