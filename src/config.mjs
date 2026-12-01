import { isAbsolute } from 'node:path'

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
  const allowUnconfined = input.allowUnconfined === true
  if (allowUnconfined && publicOrigin.protocol !== 'http:') throw Error('multiuser: unconfined workers are loopback development only')
  const requiredWorker = text(worker.command, 'worker.command')
  if (!allowUnconfined && (!isAbsolute(requiredWorker) || input.workerIsolation !== 'external')) {
    throw Error('multiuser: production requires an absolute isolation launcher and workerIsolation=external')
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
    publicOrigin,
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
    workerRoutes: routes,
    a2aClients: new Map(Object.entries(input.a2aClients ?? {}).map(([key, value]) => [key, secret(value, 'a2a client key')])),
  }
}
