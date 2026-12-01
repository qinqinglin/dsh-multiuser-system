/**
 * Same-origin requests to the multi-user Host.
 */

export type GatewayProbe =
  | { kind: 'absent' }
  | { kind: 'unavailable' }
  | { kind: 'unauthenticated' }
  | { kind: 'authenticated'; user: string; userId: string | null }

export type GatewayLoginResult =
  | { ok: true; user: string }
  | { ok: false; error: string; status?: number; code?: string }

/** Result of clearing the current browser's gateway session. */
export type GatewayLogoutResult =
  | { ok: true }
  | { ok: false; error: string }

type FetchFn = typeof fetch
export const AUTH_USER_ID_STORAGE_KEY = 'bell-harness.temporary-user-id'
const AUTH_USER_ID_CHANGED_EVENT = 'bell-harness:user-id-changed'
const SESSION_SELECTION_STORAGE_KEY = 'dsh.sessions.current'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isGatewayJson(response: Response, body: unknown): body is Record<string, unknown> {
  const contentType = response.headers.get('content-type') || ''
  return contentType.includes('application/json') && isRecord(body) && typeof body.ok === 'boolean'
}

function rememberUserId(userId: unknown): string | null {
  const normalized = typeof userId === 'string' ? userId.trim() : ''
  let previous: string | undefined
  if (typeof localStorage !== 'undefined') {
    try {
      previous = localStorage.getItem(AUTH_USER_ID_STORAGE_KEY)?.trim() ?? ''
    } catch {
      // A read failure must not block the identity transition or authentication.
    }
    if (previous !== normalized) {
      try {
        localStorage.removeItem(SESSION_SELECTION_STORAGE_KEY)
      } catch {
        // A storage failure cannot invalidate an otherwise successful gateway response.
      }
    }
    try {
      if (normalized === '') localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY)
      else localStorage.setItem(AUTH_USER_ID_STORAGE_KEY, normalized)
    } catch {
      // A storage failure cannot invalidate an otherwise successful gateway response.
    }
  }
  if (previous !== normalized && typeof globalThis.dispatchEvent === 'function' && typeof Event !== 'undefined') {
    globalThis.dispatchEvent(new Event(AUTH_USER_ID_CHANGED_EVENT))
  }
  return normalized === '' ? null : normalized
}

async function fetchCsrfToken(fetchFn: FetchFn): Promise<string> {
  const response = await fetchFn('/__gw/csrf', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  const body: unknown = await response.json()
  const token = isRecord(body) && typeof body.token === 'string' ? body.token : ''
  return response.ok ? token : ''
}

/**
 * Detect whether a gateway is in front of this origin.
 * @param fetchFn - injectable fetch (tests).
 * @param signal - optional cancellation for the owning client plugin.
 * @returns absent when the route is missing or not JSON.
 */
export async function probeGateway(fetchFn: FetchFn = fetch, signal?: AbortSignal): Promise<GatewayProbe> {
  try {
    const timeout = AbortSignal.timeout(10000)
    const requestSignal = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    const response = await fetchFn('/__gw/status', {
      cache: 'no-store',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: requestSignal,
    })
    if (response.status >= 500) return { kind: 'unavailable' }
    let body: unknown
    try {
      body = await response.json()
    } catch {
      return { kind: 'absent' }
    }
    requestSignal.throwIfAborted()
    if (!isGatewayJson(response, body)) return { kind: 'absent' }
    if (response.status === 200 && body.ok === true && typeof body.user === 'string') {
      return { kind: 'authenticated', user: body.user, userId: rememberUserId(body.userId) }
    }
    if (response.status === 401 && body.ok === false) {
      rememberUserId(null)
      return { kind: 'unauthenticated' }
    }
    return { kind: 'absent' }
  } catch {
    return { kind: 'unavailable' }
  }
}

async function csrfJsonPost(
  pathname: '/__gw/login' | '/__gw/register',
  account: string,
  password: string,
  fetchFn: FetchFn,
): Promise<GatewayLoginResult> {
  try {
    const token = await fetchCsrfToken(fetchFn)
    if (token === '') return { ok: false, error: '' }

    const response = await fetchFn(pathname, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username: account, password, csrf: token }),
    })
    const body: unknown = await response.json().catch(() => null)
    if (response.ok && isRecord(body) && body.ok === true) {
      rememberUserId(body.userId)
      return { ok: true, user: typeof body.user === 'string' ? body.user : account }
    }
    const error = isRecord(body) && typeof body.error === 'string' ? body.error : ''
    return { ok: false, error, status: response.status,
      code: isRecord(body) && typeof body.code === 'string' ? body.code : undefined }
  } catch {
    return { ok: false, error: '' }
  }
}

/**
 * Exchange an account name and password for a gateway session cookie.
 * @param account - portal account name, sent in the gateway's `username` field.
 * @param password - portal password.
 * @param fetchFn - injectable fetch (tests).
 */
export async function loginWithGateway(
  account: string,
  password: string,
  fetchFn: FetchFn = fetch,
): Promise<GatewayLoginResult> {
  return csrfJsonPost('/__gw/login', account, password, fetchFn)
}

/**
 * Register a portal account and receive a session cookie.
 * @param account - new portal account name, sent in the gateway's `username` field.
 * @param password - new portal password.
 * @param fetchFn - injectable fetch (tests).
 */
export async function registerWithGateway(
  account: string,
  password: string,
  fetchFn: FetchFn = fetch,
): Promise<GatewayLoginResult> {
  return csrfJsonPost('/__gw/register', account, password, fetchFn)
}

/**
 * Clear the current browser's gateway session cookie.
 * @param fetchFn - injectable fetch (tests).
 * @returns success after the gateway accepts the CSRF-protected logout.
 */
export async function logoutWithGateway(fetchFn: FetchFn = fetch): Promise<GatewayLogoutResult> {
  try {
    const token = await fetchCsrfToken(fetchFn)
    if (token === '') return { ok: false, error: '' }
    const response = await fetchFn('/__gw/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ csrf: token }),
    })
    const body: unknown = await response.json().catch(() => null)
    if (response.ok && isRecord(body) && body.ok === true) {
      rememberUserId(null)
      return { ok: true }
    }
    return { ok: false, error: isRecord(body) && typeof body.error === 'string' ? body.error : '' }
  } catch {
    return { ok: false, error: '' }
  }
}

/**
 * Reload onto the tenant instance after Set-Cookie. A model credential is not
 * part of this step: the deployment seeds one at account creation, and an
 * account without one still enters the app, where the Models onboarding asks
 * for it.
 */
export function enterAppAfterLogin(): void {
  globalThis.location.reload()
}

/**
 * Reload so the login overlay observes the cleared gateway session.
 * @returns nothing; reload starts navigation.
 */
export function returnToLoginAfterLogout(): void {
  globalThis.location.reload()
}
