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
  const pathname = new URL(request.url, 'http://localhost').pathname
  if (pathname.startsWith(prefix)) {
    const rel = pathname.slice(prefix.length)
    const target = !rel || rel.endsWith('/') ? `${rel}index.html` : rel
    const file = resolve(root, target)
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
}).listen(4189, '127.0.0.1')
