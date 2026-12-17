import { createHash, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { AuthError, TenantStore, isTicket, isUuid, ticket } from './store.mjs'
import { externalAccount, isPhone } from './account.mjs'
import { BellAi } from './bellai.mjs'
import { resolveConfig } from './config.mjs'
import { Runtime } from './runtime.mjs'
import { EmbedTickets, embedPage } from './embed.mjs'
import { SharedRuntime } from './shared-runtime.mjs'
import { createTenantProvider } from './shared-tenant.mjs'

export const name = 'dsh-multiuser-system'
export const inject = ['webServer']

const sessionCookie = 'dsh-multiuser'
const embedCookie = 'dsh-multiuser-embed'
const csrfCookie = 'dsh-multiuser-csrf'
const browserRoutes = new Map([
  ['/__gw/csrf', 'GET'], ['/__gw/status', 'GET'], ['/__gw/login', 'POST'],
  ['/__gw/register', 'POST'], ['/__gw/logout', 'POST'], ['/__gw/internal/account', 'POST'],
])
const a2aPost = new Set([
  '/a2a/chat/start', '/a2a/chat/stream', '/a2a/chat/respond', '/a2a/skills/create',
])
const documentPosts = new Set(['/a2a/documents/extract', '/a2a/documents/text'])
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
  const policy = name === embedCookie ? 'None; Secure' : 'Strict' + secure
  res.appendHeader('set-cookie', name + '=' + token + '; Path=/; HttpOnly; SameSite=' + policy + '; Max-Age=' + seconds)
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
export async function apply(ctx, input) {
  if (typeof ctx.webServer.registerDispatch !== 'function') throw Error('multiuser: install a compatible Bell Harness host with private IPC and Web dispatch')
  const config = resolveConfig(input)
  const provider = config.runtimeMode === 'single-process'
    ? ctx.get('multiuserTenantRuntime') ?? await createTenantProvider(ctx, config)
    : undefined
  ctx.effect(() => {
    const store = new TenantStore(config.stateRoot, config.workspaceRoot, config)
    const bell = new BellAi(config)
    const warn = code => ctx.logger.warn('multiuser: ' + code)
    const runtime = provider === undefined ? new Runtime(config, warn) : new SharedRuntime(config, provider, warn)
    const embed = new EmbedTickets(config)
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
      try {
        await runtime.dispose()
      } finally {
        await Promise.allSettled([...inFlight])
        store.close()
      }
    }

    function current(req) {
      return store.session(cookie(req, sessionCookie))
        ?? (embed.enabled ? store.session(cookie(req, embedCookie)) : undefined)
    }

    function sameSession(req, initial) {
      return !stopping && current(req)?.hash === initial.hash
    }

    function trust(req, requireOrigin = false, frameNavigation = false) {
      if (config.proxiedHttps
        && (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
          || req.headers['x-forwarded-proto'] !== 'https')) {
        throw new AuthError(403, 'https_proxy_required')
      }
      if (req.headers.host !== config.publicOrigin.host
        || (!frameNavigation && req.headers['sec-fetch-site'] === 'cross-site')
        || (req.headers.origin !== undefined && req.headers.origin !== config.publicOrigin.origin)
        || (requireOrigin && req.headers.origin !== config.publicOrigin.origin)) {
        throw new AuthError(403, 'origin_invalid')
      }
    }

    function invalidate(tenant) {
      if (!tenant) return
      embed.revoke(tenant.id)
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
        const name = cookie(req, sessionCookie) !== undefined ? sessionCookie : embedCookie
        setCookie(res, config, name, '', 0)
        json(res, 200, { ok: true })
        return
      }

      const { username, password } = value
      const isRegistration = path === '/__gw/register'
      if (isRegistration && !config.registerEnabled) throw new AuthError(403, 'registration_disabled')
      if (typeof username !== 'string' || typeof password !== 'string') {
        throw new AuthError(400, 'invalid_request')
      }
      const forwardedAddress = req.headers['x-real-ip']
      const address = config.proxiedHttps && typeof forwardedAddress === 'string' && isIP(forwardedAddress)
        ? forwardedAddress : req.socket.remoteAddress
      attempts.take('address:' + address, 180)
      attempts.take('account:' + createHash('sha256').update(username).digest('hex'), 8)
      await withAccount(username, async () => {
        if (isRegistration) store.checkRegistration(username.trim())
        const { user, previousId } = await bell.call(isRegistration ? 'register' : 'login', username, password)
        const account = user.phone
        const openSession = () => {
          const existing = store.byPhone(account)
          if (existing && isUuid(previousId) && existing.bell_id === previousId.toLowerCase()) {
            store.syncAccount(account, { previousId, id: user.id })
            embed.revoke(existing.id)
            runtime.revoke(existing.id)
          }
          let tenant
          try { tenant = store.ensure(user, { registering: isRegistration }) }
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

    async function phoneTenant(req, phone) {
      // Only the configured account service identity may assert a phone for browser login.
      if (req.headers['x-bell-client-id'] !== config.bellClient
        || !safeEqual(req.headers['x-bell-service-key'], config.bellSecret)) {
        throw new AuthError(401, 'unauthenticated')
      }
      return resolvePhoneTenant(phone)
    }

    async function resolvePhoneTenant(phone) {
      if (!isPhone(phone)) throw new AuthError(422, 'invalid_identity')
      return withAccount(phone, async () => {
        const { user, registered } = await bell.call('phone-login', phone)
        if (user.phone !== phone) throw new AuthError(502, 'identity_invalid')
        if (stopping) throw new AuthError(503, 'worker_unavailable')
        return store.ensure(user, { registering: registered })
      })
    }

    async function embedRoute(req, res, path) {
      if (!embed.enabled) throw new AuthError(404, 'route_unavailable')
      if (path === '/__gw/embed') {
        if (req.method !== 'GET') throw new AuthError(405, 'method_not_allowed')
        return embedPage(res, embed.framePolicy)
      }
      if (req.method !== 'POST') throw new AuthError(405, 'method_not_allowed')
      if (path === '/__gw/internal/embed-ticket') {
        const { value } = await readJson(req)
        const parent = embed.parent(value.parentOrigin)
        const phone = value.phone ?? value.account
        const tenant = await phoneTenant(req, typeof phone === 'string' ? phone.trim() : phone)
        return json(res, 200, { ok: true, ...embed.issue(tenant, parent) })
      }
      trust(req, true)
      if (req.headers['sec-fetch-site'] !== 'same-origin' || cookie(req, sessionCookie) !== undefined) {
        throw new AuthError(403, 'embed_isolation_required')
      }
      const { value } = await readJson(req)
      if (value.credentialless !== true) throw new AuthError(403, 'embed_isolation_required')
      const entry = embed.consume(value.ticket, value.parentOrigin)
      const tenant = entry && store.byPhone(entry.phone)
      if (!tenant?.workspace || tenant.blocked || tenant.id !== entry.id || tenant.bell_id !== entry.bellId) {
        throw new AuthError(401, 'embed_ticket_invalid')
      }
      const token = store.issue(tenant, Date.now() + config.sessionSeconds * 1000)
      setCookie(res, config, embedCookie, token, config.sessionSeconds)
      return json(res, 200, {
        ok: true, userId: tenant.bell_id,
        redirectPath: entry.sessionId ? '/?sessionId=' + encodeURIComponent(entry.sessionId) : '/',
      })
    }

    async function business(req, res, url, serveLocal) {
      const { pathname } = url
      if (pathname === '/a2a/.well-known/agent-card.json' && ['GET', 'HEAD'].includes(req.method)) {
        return serveLocal()
      }
      const rpc = req.method === 'POST' && ['/a2a', '/a2a/'].includes(pathname)
      const document = req.method === 'POST' && documentPosts.has(pathname)
      const post = req.method === 'POST' && a2aPost.has(url.pathname)
      const get = req.method === 'GET' && a2aGet.test(url.pathname)
      if (!rpc && !document && !post && !get) throw new AuthError(404, 'route_unavailable')
      const client = req.headers['x-a2a-client-id']
      const key = config.a2aClients.get(client)
      const bearer = /^Bearer\s+(.+)$/iu.exec(req.headers.authorization ?? '')
      if (!key || !safeEqual(bearer?.[1], key)) throw new AuthError(401, 'unauthenticated')
      if (rpc || document) return serveLocal()
      const input = post ? await readJson(req, 1024 ** 2) : undefined
      const external = config.runtimeMode === 'single-process' && config.a2aExternalIdentityClients.has(client)
      const field = external ? 'user_id' : 'user_phone'
      const other = external ? 'user_phone' : 'user_id'
      const suppliedIdentity = post ? input.value[field] : url.searchParams.get(field)
      const identity = !external && typeof suppliedIdentity === 'string' ? suppliedIdentity.trim() : suppliedIdentity
      const externalIdentity = external ? externalAccount(client, identity) : undefined
      if (!(external ? externalIdentity !== undefined : isPhone(identity))
        || (post && Object.hasOwn(input.value, other))
        || (!post && (url.searchParams.getAll(field).length !== 1 || url.searchParams.has(other)))) {
        throw new AuthError(422, 'invalid_identity')
      }
      const lookup = () => store.byPhone(externalIdentity?.phone ?? identity)
      const withEmbed = post && url.pathname === '/a2a/skills/create'
        && Object.hasOwn(input.value, 'parentOrigin')
      if (withEmbed && external) throw new AuthError(422, 'invalid_identity')
      if (withEmbed && (typeof input.value.content !== 'string' || !input.value.content.trim())) {
        throw new AuthError(422, 'invalid_request')
      }
      const parent = withEmbed ? embed.parent(input.value.parentOrigin) : undefined
      let tenant = parent === undefined ? lookup() : await phoneTenant(req, identity)
      if (!tenant?.workspace && !tenant?.blocked) {
        tenant = externalIdentity === undefined
          ? await resolvePhoneTenant(identity)
          : store.ensure(externalIdentity)
      }
      if (!tenant?.workspace || tenant.blocked) throw new AuthError(404, 'tenant_unavailable')
      const valid = () => {
        if (stopping) return false
        const current = lookup()
        return current?.id === tenant.id && current.bell_id === tenant.bell_id && !current.blocked
      }
      await runtime.http(req, res, tenant, {
        body: input?.raw, value: input?.value, business: true, valid,
        accept: parent === undefined ? undefined : result => {
          if (!valid()) throw new AuthError(401, 'unauthenticated')
          return { ok: true, ...result, ...embed.issue(tenant, parent, result.session_id) }
        },
      })
    }

    async function dispatch(req, res, serveLocal) {
      if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
        throw new AuthError(400, 'invalid_request')
      }
      const url = new URL(req.url, config.publicOrigin)
      const path = url.pathname
      if (/%(?:2f|5c|00|25)/iu.test(path)) throw new AuthError(400, 'invalid_request')
      const frameNavigation = embed.enabled && req.method === 'GET' && req.headers['sec-fetch-dest'] === 'iframe'
        && ['/__gw/embed', '/', '/index.html'].includes(path)
      trust(req, false, frameNavigation)
      if (['/__gw/embed', '/__gw/embed/session', '/__gw/internal/embed-ticket'].includes(path)) {
        return embedRoute(req, res, path)
      }
      if (browserRoutes.has(path)) return account(req, res, path)
      if (matchPrefix(path, '/a2a')) return business(req, res, url, serveLocal)
      if (matchPrefix(path, '/cae-api') && req.url.split('?', 1)[0] === path) return serveLocal()
      // The local catalog handler owns service authentication.
      if (req.url === '/api/platform/agent-catalog') {
        await ctx.root.get('loader')?.await()
        return serveLocal()
      }
      if (['GET', 'HEAD'].includes(req.method)) {
        if (path === '/' || path === '/index.html') {
          res.setHeader('cache-control', 'no-store')
          if (embed.enabled) res.setHeader('content-security-policy', embed.framePolicy)
          return serveLocal({ publicIndex: true })
        }
        if (matchPrefix(path, '/assets') || matchPrefix(path, '/plugins')
          || ['/favicon.svg', '/favicon-dark.svg', '/manifest.webmanifest'].includes(path)) return serveLocal()
      }
      if (provider === undefined && !matchPrefix(path, '/api') && !matchPrefix(path, '/bell-client')
        && !config.workerRoutes.some(prefix => matchPrefix(path, prefix))) {
        throw new AuthError(404, 'route_unavailable')
      }
      const session = current(req)
      if (!session) throw new AuthError(401, 'unauthenticated')
      if (provider !== undefined && matchPrefix(path, '/bell-client')) {
        await ctx.root.get('loader')?.await()
        if (!sameSession(req, session)) throw new AuthError(401, 'unauthenticated')
        req.headers['x-bell-user-id'] = session.bell_id
        return serveLocal()
      }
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
