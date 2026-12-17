import { isAbsolute } from 'node:path'
import { engineeringEndpoint } from './engineering-http.mjs'

export function resolveCaeBackends(input) {
  if (input === undefined) return undefined
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Error('multiuser: caeBackends must be an object keyed by account')
  }
  const endpoints = new Set()
  const backends = new Map()
  for (const [account, backend] of Object.entries(input)) {
    if (!account || account.trim() !== account || !backend || typeof backend.endpoint !== 'string'
      || typeof backend.apiKey !== 'string' || backend.apiKey.length < 32 || /[^!-~]/u.test(backend.apiKey)) {
      throw Error('multiuser: each caeBackends entry requires an account, endpoint and service key')
    }
    let endpoint
    try { endpoint = engineeringEndpoint(backend.endpoint) }
    catch { throw Error('multiuser: invalid caeBackends endpoint') }
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' && !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)) {
      throw Error('multiuser: caeBackends requires HTTPS or loopback HTTP')
    }
    const host = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ? 'loopback' : url.hostname
    const target = JSON.stringify([host, url.port || (url.protocol === 'https:' ? '443' : '80'), url.pathname])
    if (endpoints.has(target)) throw Error('multiuser: caeBackends requires a distinct endpoint for every account')
    endpoints.add(target)
    backends.set(account, { endpoint, apiKey: backend.apiKey })
  }
  return backends
}

function sharedVoiceConfig(env) {
  const endpoint = env.BELLAI_VOICE_TRANSCRIPTION_URL?.trim()
  const model = env.BELLAI_VOICE_TRANSCRIPTION_MODEL?.trim()
  const apiKey = env.BELLAI_VOICE_TRANSCRIPTION_API_KEY?.trim()
  if (!endpoint && !model && !apiKey) return undefined
  if (!endpoint || !model || !apiKey) throw Error('multiuser: configure all BELLAI_VOICE_TRANSCRIPTION variables together')
  const url = URL.parse(endpoint)
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash
    || !url.pathname.endsWith('/audio/transcriptions')) {
    throw Error('multiuser: BELLAI_VOICE_TRANSCRIPTION_URL must be an HTTPS audio transcriptions endpoint')
  }
  if (apiKey.length > 512 || /[^!-~]/u.test(apiKey)) throw Error('multiuser: invalid BELLAI_VOICE_TRANSCRIPTION_API_KEY')
  return { endpoint: url.href, model, apiKey }
}

/** Resolve deployment settings once before claiming the HTTP listener. */
export function resolveConfig(input) {
  const text = (value, name) => {
    if (typeof value !== 'string' || value.trim() === '') throw Error('multiuser: missing ' + name)
    return value
  }
  const absolute = (value, name) => {
    const path = text(value, name)
    if (!isAbsolute(path)) throw Error('multiuser: ' + name + ' must be absolute')
    return path
  }
  const number = (value, fallback, lo, hi) => {
    const result = value ?? fallback
    if (!Number.isSafeInteger(result) || result < lo || result > hi) throw Error('multiuser: integer configuration out of range')
    return result
  }
  const url = (value, name) => {
    const parsed = new URL(text(value, name))
    const loopback = parsed.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(parsed.hostname)
    if (parsed.protocol !== 'https:' && !loopback) throw Error('multiuser: ' + name + ' requires HTTPS')
    if (parsed.origin + '/' !== parsed.href) throw Error('multiuser: ' + name + ' must be an origin')
    return parsed
  }
  const workspaceLayout = input.workspaceLayout ?? 'split'
  if (workspaceLayout !== 'split' && workspaceLayout !== 'account') {
    throw Error('multiuser: workspaceLayout must be split or account')
  }
  const legacyUnixUserPrefix = input.legacyUnixUserPrefix
  if (legacyUnixUserPrefix !== undefined && (workspaceLayout !== 'account' || process.platform !== 'linux'
    || typeof legacyUnixUserPrefix !== 'string' || !/^[a-z_][a-z0-9_-]{0,19}$/u.test(legacyUnixUserPrefix))) {
    throw Error('multiuser: legacyUnixUserPrefix requires account layout, Linux and a valid Unix username prefix')
  }
  const runtimeMode = input.runtimeMode ?? 'worker'
  if (!['worker', 'single-process'].includes(runtimeMode)) throw Error('multiuser: invalid runtimeMode')
  const worker = input.worker ?? {}
  const workerArgs = worker.args ?? []
  if (!Array.isArray(workerArgs) || workerArgs.some(value => typeof value !== 'string')) throw Error('multiuser: invalid worker args')
  const workerEnv = worker.env ?? {}
  if (Object.entries(workerEnv).some(([key, value]) => !/^[A-Z_][A-Z0-9_]*$/u.test(key) || typeof value !== 'string')) {
    throw Error('multiuser: invalid worker environment')
  }
  const secret = (value, name) => {
    const token = text(value, name)
    if (Buffer.byteLength(token) < 32) throw Error('multiuser: ' + name + ' requires at least 32 bytes')
    return token
  }
  const publicOrigin = url(input.publicOrigin, 'publicOrigin')
  const embedOrigins = input.embedAllowedOrigins ?? []
  if (!Array.isArray(embedOrigins) || embedOrigins.length > 32) throw Error('multiuser: invalid embedAllowedOrigins')
  const embedAllowedOrigins = new Set(embedOrigins.map(value => url(value, 'embedAllowedOrigins').origin))
  const allowUnconfined = input.allowUnconfined === true
  let requiredWorker
  if (runtimeMode === 'worker') {
    if (allowUnconfined && publicOrigin.protocol !== 'http:') throw Error('multiuser: unconfined workers are loopback development only')
    requiredWorker = text(worker.command, 'worker.command')
    if (!allowUnconfined && (!isAbsolute(requiredWorker) || input.workerIsolation !== 'external')) {
      throw Error('multiuser: production requires an absolute isolation launcher and workerIsolation=external')
    }
  } else if (legacyUnixUserPrefix !== undefined) {
    throw Error('multiuser: single-process requires shared directory ownership')
  }
  const a2aClients = input.a2aClients ?? JSON.parse(process.env.A2A_CLIENT_KEYS ?? '{}')
  const externalIdentityClients = input.a2aExternalIdentityClients
    ?? (runtimeMode === 'single-process' ? JSON.parse(process.env.A2A_EXTERNAL_IDENTITY_CLIENTS ?? '[]') : [])
  if (!Array.isArray(externalIdentityClients)
    || externalIdentityClients.some(id => typeof id !== 'string' || !Object.hasOwn(a2aClients, id))) {
    throw Error('multiuser: invalid A2A external identity clients')
  }
  const routes = input.workerRoutes ?? []
  if (!Array.isArray(routes) || routes.some(route => typeof route !== 'string'
    || !/^\/[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/u.test(route)
    || /^\/(?:a2a|api|plugins|assets)(?:\/|$)/u.test(route))) {
    throw Error('multiuser: invalid additional worker route')
  }
  return {
    stateRoot: absolute(input.stateRoot, 'stateRoot'),
    workspaceRoot: absolute(input.workspaceRoot, 'workspaceRoot'),
    workspaceLayout, legacyUnixUserPrefix, runtimeMode,
    caeBackendsFile: runtimeMode === 'single-process' && process.env.DSH_CAE_BACKENDS_FILE !== undefined
      ? absolute(process.env.DSH_CAE_BACKENDS_FILE, 'DSH_CAE_BACKENDS_FILE') : undefined,
    caeBackends: runtimeMode === 'single-process' ? resolveCaeBackends(input.caeBackends) : undefined,
    sharedVoice: runtimeMode === 'single-process' ? sharedVoiceConfig(process.env) : undefined,
    publicOrigin, embedAllowedOrigins, proxiedHttps: runtimeMode === 'single-process' && publicOrigin.protocol === 'https:',
    bellOrigin: url(input.authOrigin ?? input.bellOrigin, 'authOrigin'),
    bellClient: text(input.authClient ?? input.bellClient, 'authClient'),
    bellSecret: secret(input.authSecret ?? input.bellSecret, 'authSecret'),
    adminSecret: input.adminSecret ? secret(input.adminSecret, 'adminSecret') : undefined,
    sessionSeconds: number(input.sessionSeconds, 8 * 3600, 60, 86400),
    timeoutMs: number(input.timeoutMs, 8000, 100, 60000),
    workerStartupMs: number(input.workerStartupMs, 45000, 1000, 120000),
    workerIdleMs: number(input.workerIdleMs, 0, 0, 86400000),
    maxWorkers: number(input.maxWorkers, 16, 1, 256),
    registerEnabled: input.registerEnabled !== false,
    allowUnconfined,
    worker: { command: requiredWorker, args: workerArgs, env: workerEnv },
    workerRoutes: routes, a2aExternalIdentityClients: new Set(externalIdentityClients),
    a2aClients: new Map(Object.entries(a2aClients).map(([key, value]) => [key, secret(value, 'a2a client key')])),
  }
}
