import { createHash, timingSafeEqual } from 'node:crypto'
import { AuthError, TenantStore, isTicket, isUuid, ticket } from './store.mjs'
import { isPhone } from './account.mjs'
import { BellAi } from './bellai.mjs'
import { resolveConfig } from './config.mjs'
import { Runtime } from './runtime.mjs'

export const name = 'dsh-multiuser-system'
export const inject = ['webServer']

const sessionCookie = 'dsh-multiuser'
const csrfCookie = 'dsh-multiuser-csrf'
const browserRoutes = new Map([
  ['/__gw/csrf', 'GET'], ['/__gw/status', 'GET'], ['/__gw/login', 'POST'],
  ['/__gw/register', 'POST'], ['/__gw/logout', 'POST'], ['/__gw/internal/account', 'POST'],
])
const a2aPost = new Set([
  '/a2a/chat/start', '/a2a/chat/stream', '/a2a/chat/respond', '/a2a/skills/create',
  '/a2a/documents/extract', '/a2a/documents/text',
])
const a2aGet = /^\/a2a\/conversations(?:\/[A-Za-z0-9_.-]+\/(?:events|messages))?$/u
const matchPrefix = (path, prefix) => path === prefix || path.startsWith(prefix + '/')
const safeEqual = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(
  createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest(),
)

function cookie(req, name) {
  const found = (req.headers.cookie ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(name + '='))
  return found.length === 1 ? found[0].slice(name.length + 1) : undefined
}

function setCookie(res, config, name, token, seconds) {
  const secure = config.publicOrigin.protocol === 'https:' ? '; Secure' : ''
  res.appendHeader('set-cookie', name + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + seconds + secure)
}

function json(res, status, result) {
  res.writeHead(status, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(result))
}

async function readJson(req, limit = 8192) {
  if (!/^application\/json(?:\s*;|$)/iu.test(req.headers['content-type'] ?? '')) throw new AuthError(415, 'json_required')
  if (Number(req.headers['content-length']) > limit) throw new AuthError(413, 'request_too_large')
  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > limit) throw new AuthError(413, 'request_too_large')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks, length)
  let value
  try { value = JSON.parse(raw.toString('utf8')) }
  catch { throw new AuthError(400, 'invalid_request') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuthError(400, 'invalid_request')
  return { value, raw }
}

class Attempts {
  constructor() { this.keys = new Map() }
  take(key, limit) {
    const now = Date.now()
    const windowMs = 60000
    if (this.keys.size >= 8192) {
      for (const [id, record] of this.keys) if (record.until <= now) this.keys.delete(id)
      if (!this.keys.has(key) && this.keys.size >= 8192) throw new AuthError(429, 'rate_limited')
    }
    let current = this.keys.get(key)
    if (current === undefined || current.until <= now) {
      current = { count: 0, until: now + windowMs }
      this.keys.set(key, current)
    }
    if (++current.count > limit) throw new AuthError(429, 'rate_limited')
  }
}

/** Attach the account routes and private tenant transport to a required-dispatch listener. */
export function apply(ctx, input) {
  if (typeof ctx.webServer.registerDispatch !== 'function') throw Error('multiuser: install a compatible Bell Harness host with private IPC and Web dispatch')
  const config = resolveConfig(input)
  ctx.effect(() => {
    const store = new TenantStore(config.stateRoot, config.workspaceRoot)
    const bell = new BellAi(config)
    const runtime = new Runtime(config, code => ctx.logger.warn('multiuser: ' + code))
    const attempts = new Attempts()
    const busy = new Set()
    const inFlight = new Set()
    let stopping = false
    let unregister
    try {
      unregister = ctx.webServer.registerDispatch({ http, upgrade })
    } catch (error) {
      store.close()
      throw error
    }
    return async () => {
      stopping = true
      unregister()
      await runtime.dispose()
      await Promise.allSettled([...inFlight])
      store.close()
    }

    function current(req) {
      return store.session(cookie(req, sessionCookie))
    }

    function sameSession(req, initial) {
      return !stopping && current(req)?.hash === initial.hash
    }

    function trust(req, requireOrigin = false) {
      if (req.headers.host !== config.publicOrigin.host
        || req.headers['sec-fetch-site'] === 'cross-site'
        || (req.headers.origin !== undefined && req.headers.origin !== config.publicOrigin.origin)
        || (requireOrigin && req.headers.origin !== config.publicOrigin.origin)) {
        throw new AuthError(403, 'origin_invalid')
      }
    }

    function invalidate(tenant) {
      if (!tenant) return
      store.revoke(tenant.id)
      runtime.revoke(tenant.id)
    }

    async function withAccount(phone, run) {
      if (busy.has(phone)) throw new AuthError(429, 'account_busy')
      busy.add(phone)
      try { return await run() }
      finally { busy.delete(phone) }
    }

    async function account(req, res, path) {
      if (req.method !== browserRoutes.get(path)) throw new AuthError(405, 'method_not_allowed')
      if (path === '/__gw/status') {
        const session = current(req)
        if (!session) throw new AuthError(401, 'unauthenticated')
        json(res, 200, { ok: true, user: session.phone, userId: session.bell_id })
        return
      }
      if (path === '/__gw/csrf') {
        const existing = cookie(req, csrfCookie)
        const token = isTicket(existing) ? existing : ticket()
        setCookie(res, config, csrfCookie, token, 600)
        json(res, 200, { ok: true, token })
        return
      }
      if (path === '/__gw/internal/account') {
        if (!config.adminSecret || !safeEqual(req.headers.authorization, 'Bearer ' + config.adminSecret)) {
          throw new AuthError(401, 'unauthenticated')
        }
        const { value } = await readJson(req)
        const account = value.phone
        if (typeof account !== 'string' || !isUuid(value.userId)) throw new AuthError(400, 'invalid_request')
        await withAccount(account, async () => {
          if (value.action === 'provision') store.ensure({ phone: account, id: value.userId })
          else if (['revoke', 'disable', 'enable', 'rotate'].includes(value.action)) {
            if (value.action === 'rotate' && !isUuid(value.previousUserId)) throw new AuthError(400, 'invalid_request')
            store.syncAccount(account, {
              id: value.userId, previousId: value.action === 'rotate' ? value.previousUserId : undefined,
              disabled: value.action === 'disable' ? true : value.action === 'enable' ? false : undefined,
            })
            invalidate(store.byPhone(account))
          } else throw new AuthError(400, 'invalid_request')
        })
        json(res, 200, { ok: true })
        return
      }
      trust(req, true)
      const { value } = await readJson(req)
      if (!isTicket(value.csrf) || !safeEqual(value.csrf, cookie(req, csrfCookie))) throw new AuthError(403, 'csrf_invalid')
      if (path === '/__gw/logout') {
        const session = current(req)
        if (session) await withAccount(session.phone, () => invalidate(session))
        setCookie(res, config, sessionCookie, '', 0)
        json(res, 200, { ok: true })
        return
      }

      const { username, password } = value
      const isRegistration = path === '/__gw/register'
      if (isRegistration && !config.registerEnabled) throw new AuthError(403, 'registration_disabled')
      if (typeof username !== 'string' || typeof password !== 'string') {
        throw new AuthError(400, 'invalid_request')
      }
      attempts.take('address:' + req.socket.remoteAddress, 180)
      attempts.take('account:' + createHash('sha256').update(username).digest('hex'), 8)
      await withAccount(username, async () => {
        const { user, previousId } = await bell.call(isRegistration ? 'register' : 'login', username, password)
        const account = user.phone
        const openSession = () => {
          const existing = store.byPhone(account)
          if (existing && isUuid(previousId) && existing.bell_id === previousId.toLowerCase()) {
            store.syncAccount(account, { previousId, id: user.id })
            runtime.revoke(existing.id)
          }
          let tenant
          try { tenant = store.ensure(user) }
          catch (error) {
            if (error instanceof AuthError && error.status === 409) throw error
            if (isRegistration) throw new AuthError(503, 'account_created_workspace_pending')
            throw error
          }
          if (stopping) throw new AuthError(503, 'worker_unavailable')
          const token = store.issue(tenant, Date.now() + config.sessionSeconds * 1000)
          setCookie(res, config, sessionCookie, token, config.sessionSeconds)
          json(res, isRegistration ? 201 : 200, { ok: true, user: account, userId: tenant.bell_id })
        }
        if (account === username) openSession()
        else await withAccount(account, openSession)
      })
    }

    async function business(req, res, url) {
      const post = req.method === 'POST' && a2aPost.has(url.pathname)
      const get = req.method === 'GET' && a2aGet.test(url.pathname)
      if (!post && !get) throw new AuthError(404, 'route_unavailable')
      const key = config.a2aClients.get(req.headers['x-a2a-client-id'])
      if (!key || !safeEqual(req.headers.authorization, 'Bearer ' + key)) throw new AuthError(401, 'unauthenticated')
      const input = post ? await readJson(req, url.pathname.startsWith('/a2a/documents/') ? 36 * 1024 ** 2 : 1024 ** 2) : undefined
      const phone = post ? input.value.user_phone : url.searchParams.get('user_phone')
      if (!isPhone(phone) || (post && input.value.user_id !== undefined)
        || (!post && (url.searchParams.getAll('user_phone').length !== 1 || url.searchParams.has('user_id')))) {
        throw new AuthError(422, 'invalid_identity')
      }
      const tenant = store.byPhone(phone)
      if (!tenant?.workspace || tenant.blocked) throw new AuthError(404, 'tenant_unavailable')
      await runtime.http(req, res, tenant, {
        body: input?.raw, business: true,
        valid: () => !stopping && store.byPhone(phone)?.bell_id === tenant.bell_id && !store.byPhone(phone)?.blocked,
      })
    }

    async function dispatch(req, res, serveLocal) {
      trust(req)
      if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
        throw new AuthError(400, 'invalid_request')
      }
      const url = new URL(req.url, config.publicOrigin)
      const path = url.pathname
      if (/%(?:2f|5c|00|25)/iu.test(path)) throw new AuthError(400, 'invalid_request')
      if (browserRoutes.has(path)) return account(req, res, path)
      if (matchPrefix(path, '/a2a')) return business(req, res, url)
      if (['GET', 'HEAD'].includes(req.method)) {
        if (path === '/' || path === '/index.html') {
          res.setHeader('cache-control', 'no-store')
          return serveLocal({ publicIndex: true })
        }
        if (matchPrefix(path, '/assets') || matchPrefix(path, '/plugins')
          || ['/favicon.svg', '/favicon-dark.svg', '/manifest.webmanifest'].includes(path)) return serveLocal()
      }
      if (!matchPrefix(path, '/api') && !matchPrefix(path, '/bell-client')
        && !config.workerRoutes.some(prefix => matchPrefix(path, prefix))) {
        throw new AuthError(404, 'route_unavailable')
      }
      const session = current(req)
      if (!session) throw new AuthError(401, 'unauthenticated')
      await runtime.http(req, res, session, { valid: () => sameSession(req, session) })
    }

    function http(req, res, serveLocal) {
      const task = dispatch(req, res, serveLocal).catch(error => {
        if (res.destroyed) return
        if (res.headersSent) return res.destroy()
        const expected = error instanceof AuthError
        if (!expected) ctx.logger.warn('multiuser: request_failed')
        const status = expected ? error.status : 503
        if (status === 429) res.setHeader('retry-after', '60')
        const code = expected ? error.code : 'worker_unavailable'
        const isBusiness = /^\/a2a(?:\/|\?|$)/u.test(req.url ?? '')
        json(res, status, isBusiness ? { error: { code, message: code } } : { ok: false, code })
      })
      inFlight.add(task)
      void task.finally(() => inFlight.delete(task))
      return task
    }

    async function upgrade(req, socket, head) {
      try {
        trust(req, true)
        if (req.url !== '/api/remote.mux') throw new AuthError(404, 'route_unavailable')
        const tenant = current(req)
        if (!tenant) throw new AuthError(401, 'unauthenticated')
        await runtime.upgrade(req, socket, head, tenant, () => sameSession(req, tenant))
      } catch (error) {
        if (!socket.destroyed) socket.end('HTTP/1.1 ' + (error instanceof AuthError ? error.status : 503)
          + ' Request rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      }
    }
  }, 'multiuser: authenticated Web dispatcher')
}
