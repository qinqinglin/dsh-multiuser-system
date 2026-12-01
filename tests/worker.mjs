import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tenantUserHeader } from '../src/runtime.mjs'

const token = randomBytes(32).toString('base64url')
const session = 'dsh-auth-fixture=' + randomBytes(32).toString('base64url')
const server = createServer(async (req, res) => {
  if (req.url === '/?token=' + token) {
    res.writeHead(303, { 'set-cookie': session + '; Path=/; Max-Age=3600', location: './' }).end()
    return
  }
  if (req.headers.cookie !== session && !req.url.startsWith('/a2a/')) return res.writeHead(401).end()
  if (req.url === '/api/file' && req.method === 'POST') {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    await writeFile('shared-name.txt', Buffer.concat(chunks))
    return res.writeHead(201).end()
  }
  if (req.url === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: ready\n\n')
    return
  }
  const file = await readFile('shared-name.txt', 'utf8')
  res.setHeader('set-cookie', session + '; Path=/')
  res.end(JSON.stringify({ file, tenant: process.env.DSH_MULTIUSER_TENANT_ID, accountId: req.headers[tenantUserHeader] }))
})
server.listen(process.env.DSH_MULTIUSER_SOCKET, () => console.log('dsh web: http://127.0.0.1/?token=' + token))
