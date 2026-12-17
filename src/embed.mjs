import { createHash } from 'node:crypto'
import { AuthError, isTicket, ticket } from './store.mjs'

const lifetimeSeconds = 60
const capacity = 1000

export class EmbedTickets {
  constructor({ publicOrigin, embedAllowedOrigins }) {
    this.origin = publicOrigin.origin
    this.parents = embedAllowedOrigins
    this.enabled = this.parents.size > 0
    this.framePolicy = "frame-ancestors 'self' " + [...this.parents].join(' ')
    this.pending = new Map()
  }

  parent(value) {
    if (!this.enabled) throw new AuthError(404, 'route_unavailable')
    if (!this.parents.has(value)) throw new AuthError(403, 'embed_parent_denied')
    return value
  }

  issue(tenant, parentOrigin, sessionId) {
    const now = Date.now()
    for (const [token, entry] of this.pending) {
      if (entry.expires <= now) this.pending.delete(token)
    }
    if (this.pending.size >= capacity) throw new AuthError(429, 'embed_capacity')
    const token = ticket()
    this.pending.set(token, {
      id: tenant.id, phone: tenant.phone, bellId: tenant.bell_id, parentOrigin, sessionId,
      expires: now + lifetimeSeconds * 1000,
    })
    return { embedUrl: this.origin + '/__gw/embed#' + token, expiresIn: lifetimeSeconds }
  }

  consume(token, parentOrigin) {
    if (!isTicket(token)) return undefined
    const entry = this.pending.get(token)
    if (!entry || entry.parentOrigin !== parentOrigin) return undefined
    this.pending.delete(token)
    return entry.expires > Date.now() ? entry : undefined
  }

  revoke(tenantId) {
    for (const [token, entry] of this.pending) {
      if (entry.id === tenantId) this.pending.delete(token)
    }
  }
}

export function acceptedJson(chunk, accept) {
  let result
  try { result = JSON.parse(chunk) }
  catch { throw new AuthError(502, 'invalid_a2a_response') }
  if (typeof result?.session_id !== 'string' || !result.session_id
    || typeof result.conversation_id !== 'string' || !result.conversation_id) {
    throw new AuthError(502, 'invalid_a2a_response')
  }
  return Buffer.from(JSON.stringify(accept(result)))
}

// Keep the bearer ticket out of HTTP requests and remove it from the frame's history before use.
const script = `(async () => {
  const ticket = location.hash.slice(1)
  history.replaceState(null, '', location.pathname)
  const parentOrigin = location.ancestorOrigins?.[0]
  try {
    if (!ticket) throw new Error('登录链接无效，请从外部系统重新打开')
    if (window.credentialless !== true || !parentOrigin) {
      throw new Error('请使用新版 Edge 或 Chrome，并为 iframe 设置 credentialless 后重新打开')
    }
    const response = await fetch('/__gw/embed/session', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket, parentOrigin, credentialless: true }),
    })
    const session = await response.json()
    if (!response.ok) throw new Error('登录链接已失效，请从外部系统重新打开')
    const status = await fetch('/__gw/status', { credentials: 'include', cache: 'no-store' })
    if (!status.ok || (await status.json()).userId !== session.userId) {
      throw new Error('隔离登录未成功，请重新打开')
    }
    location.replace(session.redirectPath)
  } catch (error) {
    document.getElementById('status').textContent = error.message
  }
})()`

const scriptHash = createHash('sha256').update(script).digest('base64')

export function embedPage(res, framePolicy) {
  res.writeHead(200, {
    'cache-control': 'no-store',
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': framePolicy + "; default-src 'none'; connect-src 'self'; base-uri 'none'; script-src 'sha256-" + scriptHash + "'",
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  })
  res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>打开 Bell Harness</title>'
    + '<p id="status">正在进入 Bell Harness…</p><script>' + script + '</script></html>')
}
