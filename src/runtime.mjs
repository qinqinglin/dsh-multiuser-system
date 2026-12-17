import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { AuthError } from './store.mjs'
import { acceptedJson } from './embed.mjs'

export const tenantUserHeader = 'x-bell-user-id'

const authority = '127.0.0.1'
const isolationVariables = ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TMPDIR', 'TMP', 'TEMP']
const stripped = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding',
  'upgrade', 'host', 'forwarded', 'origin', 'referer', 'cookie', 'authorization',
])

function headersFor(source, { response = false, business = false, upgrade = false } = {}) {
  const nominated = (String(source.connection ?? '')).toLowerCase().split(/\s*,\s*/u)
  return Object.fromEntries(Object.entries(source).filter(([key]) => {
    if (key === 'set-cookie' || key.startsWith('x-forwarded-') || key.startsWith('sec-fetch-')
      || key.startsWith('x-bell-') || key === 'x-real-ip') return false
    if (!response && business && key === 'authorization') return !nominated.includes(key)
    if (upgrade && ['connection', 'upgrade'].includes(key)) return true
    return !stripped.has(key) && !nominated.includes(key)
  }))
}

function requestWorker(worker, options) {
  return request({ socketPath: worker.socket, agent: false, ...options })
}

function exchange(worker, token, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = requestWorker(worker, { method: 'GET', path: '/?token=' + token, headers: { host: authority } })
    req.setTimeout(timeoutMs, () => req.destroy())
    req.once('error', reject)
    req.once('response', res => {
      const matches = (res.headers['set-cookie'] ?? [])
        .filter(value => /^dsh-auth-[A-Za-z0-9_-]+=[A-Za-z0-9_.-]+(?:;|$)/u.test(value))
      const match = matches.length === 1 ? matches[0] : ''
      const seconds = Number(/;\s*Max-Age=(\d+)(?:;|$)/iu.exec(match)?.[1])
      res.resume()
      if (res.statusCode === 303 && res.headers.location === './' && seconds > 0 && Number.isSafeInteger(seconds)) {
        resolve({ cookie: match.split(';', 1)[0], renewAt: Date.now() + Math.round(seconds * 900) })
      } else reject(Error('worker rejected its IPC credential exchange'))
    })
    req.end()
  })
}

/** Owns one process per active tenant, sharing neither credentials nor routing state. */
export class Runtime {
  constructor(config, onError) {
    this.config = config
    this.onError = onError
    this.workers = new Map()
    this.closed = false
    this.channels = new Map()
  }

  async start(tenant, record) {
    const { config } = this
    if (realpathSync(tenant.workspace) !== tenant.workspace || realpathSync(tenant.home) !== tenant.home) {
      throw new AuthError(503, 'workspace_unavailable')
    }
    const ipc = mkdtempSync(join(tmpdir(), 'dmu-'))
    const socket = process.platform === 'win32' ? '\\\\.\\pipe\\dsh-multiuser-' + ipc.split(/[\\/]/u).at(-1) : join(ipc, 'h')
    const baseEnv = Object.fromEntries(isolationVariables.map(key => [key, process.env[key]]).filter(([, value]) => value))
    const child = spawn(config.worker.command, config.worker.args, {
      cwd: tenant.workspace, shell: false, windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: {
        ...baseEnv, ...config.worker.env,
        HOME: tenant.home, USERPROFILE: tenant.home, DSH_HOME: tenant.home,
        DSH_MULTIUSER_SOCKET: socket, DSH_MULTIUSER_IPC: ipc,
        DSH_MULTIUSER_WORKSPACE: tenant.workspace, DSH_MULTIUSER_TENANT_ID: tenant.id,
      },
    })
    record.child = child
    record.socket = socket
    record.closed = new Promise(resolve => child.once('close', resolve))
    child.once('close', () => {
      if (this.workers.get(tenant.id) === record) this.workers.delete(tenant.id)
      clearTimeout(record.idle)
      try {
        if (process.platform !== 'win32') {
          try { unlinkSync(socket) }
          catch (error) { if (error?.code !== 'ENOENT') throw error }
        }
        rmdirSync(ipc)
      } catch (error) {
        if (error?.code !== 'ENOENT') this.onError('worker_ipc_cleanup_failed')
      }
    })
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    const token = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(Error('worker did not become ready')), config.workerStartupMs)
      const exited = () => finish(Error('worker exited during startup'))
      const finish = (error, value) => {
        clearTimeout(timer)
        child.off('close', exited)
        lines.off('line', read)
        if (error) reject(error)
        else resolve(value)
      }
      const read = line => {
        const match = /^dsh web: http:\/\/127\.0\.0\.1\/\?token=([A-Za-z0-9_-]{43})$/u.exec(line)
        if (match) finish(undefined, match[1])
      }
      child.on('error', error => finish(error))
      child.once('close', exited)
      lines.on('line', read)
    })
    record.token = token
    await this.workerCookie(record)
    return record
  }

  async workerCookie(record) {
    if (!record.auth || record.auth.renewAt <= Date.now()) {
      record.refresh ??= exchange(record, record.token, this.config.timeoutMs)
        .then(auth => { record.auth = auth })
        .finally(() => { record.refresh = undefined })
      try { await record.refresh }
      catch { throw new AuthError(502, 'worker_unavailable') }
    }
    return record.auth.cookie
  }

  async acquire(tenant) {
    if (this.closed) throw new AuthError(503, 'worker_unavailable')
    let record = this.workers.get(tenant.id)
    if (!record) {
      if (this.workers.size >= this.config.maxWorkers) throw new AuthError(503, 'worker_capacity')
      record = { users: 0 }
      this.workers.set(tenant.id, record)
      record.ready = this.start(tenant, record).catch(async () => {
        await this.stop(record)
        if (this.workers.get(tenant.id) === record) this.workers.delete(tenant.id)
        this.onError('worker_start_failed')
        throw new AuthError(503, 'worker_unavailable')
      })
    }
    clearTimeout(record.idle)
    record.users++
    await record.ready
    if (this.closed || record.stopping || this.workers.get(tenant.id) !== record) throw new AuthError(503, 'worker_unavailable')
    const release = () => {
      if (--record.users === 0 && !record.stopping && this.config.workerIdleMs !== 0) {
        // Keep an admitted worker intact until it serves no streams or requests.
        record.idle = setTimeout(() => {
          if (record.users === 0) void this.stop(record)
        }, this.config.workerIdleMs)
        record.idle.unref()
      }
    }
    return { record, release }
  }

  async stop(record) {
    if (!record.child || record.stopping) return record.closed
    record.stopping = true
    clearTimeout(record.idle)
    const timer = setTimeout(() => record.child.kill('SIGKILL'), 8000)
    try {
      record.child.kill()
      await record.closed
    } finally {
      clearTimeout(timer)
    }
  }

  watch(tenant, close) {
    if (this.closed) {
      close()
      return () => {}
    }
    let channels = this.channels.get(tenant.id)
    if (!channels) this.channels.set(tenant.id, channels = new Set())
    channels.add(close)
    const expires = tenant.expires === undefined ? undefined : setTimeout(close, Math.max(1, tenant.expires - Date.now()))
    expires?.unref()
    return () => {
      clearTimeout(expires)
      channels.delete(close)
      if (channels.size === 0 && this.channels.get(tenant.id) === channels) this.channels.delete(tenant.id)
    }
  }

  revoke(tenantId) {
    for (const close of this.channels.get(tenantId) ?? []) close()
    this.channels.delete(tenantId)
  }

  async dispose() {
    this.closed = true
    for (const id of this.channels.keys()) this.revoke(id)
    await Promise.allSettled([...this.workers.values()].map(record => this.stop(record)))
  }

  async http(req, res, tenant, { body, business = false, valid = () => true, accept } = {}) {
    const { record, release } = await this.acquire(tenant)
    try {
      const cookie = business ? undefined : await this.workerCookie(record)
      if (res.destroyed) return
      if (!valid()) throw new AuthError(401, 'unauthenticated')
      const headers = headersFor(req.headers, { business })
      headers.host = authority
      headers[tenantUserHeader] = tenant.bell_id
      if (cookie !== undefined) headers.cookie = cookie
      if (accept) delete headers['accept-encoding']
      if (body !== undefined) headers['content-length'] = String(body.length)
      const upstream = requestWorker(record, { method: req.method, path: req.url, headers })
      const dispose = this.watch(tenant, () => { upstream.destroy(); res.destroy() })
      const abort = () => upstream.destroy()
      res.once('close', abort)
      try {
        await new Promise((resolve, reject) => {
          upstream.once('error', reject)
          upstream.once('response', response => {
            if (accept && response.statusCode === 202) {
              void (async () => {
                const chunks = []
                let size = 0
                for await (const chunk of response) {
                  size += chunk.length
                  if (size > 8192) throw new AuthError(502, 'invalid_a2a_response')
                  chunks.push(chunk)
                }
                const result = acceptedJson(Buffer.concat(chunks), accept)
                res.writeHead(202, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
                res.end(result)
              })().then(resolve, reject)
              return
            }
            const output = headersFor(response.headers, { response: true })
            output['cache-control'] = 'private, no-store'
            res.writeHead(response.statusCode ?? 502, output)
            void pipeline(response, res).then(resolve, reject)
          })
          if (body !== undefined) upstream.end(body)
          else {
            req.on('error', abort)
            req.pipe(upstream)
          }
        })
      } catch (error) {
        if (!res.destroyed) throw error instanceof AuthError ? error : new AuthError(502, 'worker_unavailable')
      } finally {
        req.off('error', abort)
        res.off('close', abort)
        dispose()
      }
    } finally {
      release()
    }
  }

  async upgrade(req, socket, head, tenant, valid) {
    const { record, release } = await this.acquire(tenant)
    let cookie
    try { cookie = await this.workerCookie(record) }
    catch (error) { release(); throw error }
    if (socket.destroyed || !valid()) {
      release()
      socket.destroy()
      return
    }
    const headers = headersFor(req.headers, { upgrade: true })
    Object.assign(headers, { host: authority, cookie, [tenantUserHeader]: tenant.bell_id })
    const upstream = requestWorker(record, { method: 'GET', path: req.url, headers })
    let remote
    const dispose = this.watch(tenant, () => socket.destroy())
    socket.once('close', () => { upstream.destroy(); remote?.destroy(); dispose(); release() })
    upstream.once('error', () => socket.destroy())
    upstream.once('response', response => { response.destroy(); socket.destroy() })
    upstream.once('upgrade', (response, upgraded, remoteHead) => {
      remote = upgraded
      upgraded.once('error', () => socket.destroy())
      upgraded.once('close', () => socket.destroy())
      const reply = headersFor(response.headers, { upgrade: true, response: true })
      socket.write('HTTP/1.1 101 Switching Protocols\r\n'
        + Object.entries(reply).flatMap(([name, value]) => [value].flat().map(item => name + ': ' + item + '\r\n')).join('')
        + '\r\n')
      if (remoteHead.length) socket.write(remoteHead)
      if (head.length) upgraded.write(head)
      upgraded.pipe(socket).pipe(upgraded)
    })
    upstream.end()
  }
}
