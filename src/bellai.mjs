import { AuthError, isUuid } from './store.mjs'

/** BellAI owns password verification and browser-eligible account state. */
export class BellAi {
  constructor({ bellOrigin, bellClient, bellSecret, timeoutMs }) {
    this.url = bellOrigin
    this.timeoutMs = timeoutMs
    this.headers = {
      'content-type': 'application/json', accept: 'application/json',
      'x-bell-client-id': bellClient, 'x-bell-service-key': bellSecret,
    }
  }

  async call(operation, account, password) {
    let response
    let data
    try {
      response = await fetch(new URL('/api/v1/internal/users/' + operation, this.url), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs),
        headers: this.headers, body: JSON.stringify({ phone: account, password }),
      })
      data = await response.json()
    } catch {
      throw new AuthError(502, 'bell_unavailable')
    }
    if (!response.ok) {
      if (operation === 'phone-login' && response.status === 401) throw new AuthError(401, 'unauthenticated')
      if (data?.detail === '服务身份认证失败') throw new AuthError(502, 'bell_unavailable')
      if (operation === 'login' && [400, 401, 422].includes(response.status)) {
        throw new AuthError(401, 'bad_credentials')
      }
      if (operation === 'register' && [400, 422].includes(response.status)) throw new AuthError(400, 'invalid_registration')
      if (response.status === 403) throw new AuthError(403, 'account_disabled')
      if (operation === 'register' && response.status === 409) throw new AuthError(409, 'phone_taken')
      if (response.status === 429) throw new AuthError(429, 'rate_limited')
      throw new AuthError(502, 'bell_unavailable')
    }
    const user = data?.user
    if (!isUuid(user?.id) || typeof user?.phone !== 'string' || user?.status !== 'active'
      || (['login', 'phone-login'].includes(operation) && data.authenticated !== true)
      || (operation === 'register' && response.status !== 201)) {
      throw new AuthError(502, 'identity_invalid')
    }
    return { user, previousId: data.previousUserId, registered: data.registered === true }
  }
}
