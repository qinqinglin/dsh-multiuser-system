import { sameCaeBackend } from './cae-backends.mjs'
import { AuthError } from './store.mjs'

/** Routes admitted requests to tenant-owned services in the current process. */
export class SharedRuntime {
  constructor(config, provider, warn) {
    this.limit = config.maxWorkers
    this.provider = provider
    this.warn = warn
    this.scopes = new Map()
    this.closed = false
  }

  async scope(tenant, valid) {
    while (valid() && !this.closed) {
      let record = this.scopes.get(tenant.id)
      if (record?.closing) {
        await record.closing
        continue
      }
      const backend = this.provider.currentCaeBackend?.(tenant)
      if (record && !sameCaeBackend(record.backend, backend)) {
        await this.revoke(tenant.id)
        continue
      }
      if (record === undefined) {
        if (this.scopes.size >= this.limit) throw new AuthError(503, 'tenant_capacity')
        const opening = Promise.resolve().then(() => this.provider.open(tenant, backend))
        record = { opening, backend, responses: new Set(), closing: undefined }
        this.scopes.set(tenant.id, record)
      }
      let service
      try { service = await record.opening }
      catch (error) {
        if (this.scopes.get(tenant.id) === record && !record.closing) this.scopes.delete(tenant.id)
        this.warn('tenant_scope_start_failed')
        throw new AuthError(503, 'tenant_scope_unavailable')
      }
      if (record.closing || this.closed || !valid()) break
      return { record, service }
    }
    throw new AuthError(401, 'unauthenticated')
  }

  async http(req, res, tenant, { valid, business, value, accept }) {
    const { record, service } = await this.scope(tenant, valid)
    const active = () => !record.closing && !this.closed && valid()
    if (!active()) throw new AuthError(401, 'unauthenticated')
    record.responses.add(res)
    try { await service.http(req, res, active, { business, value, accept }) }
    finally { record.responses.delete(res) }
  }

  async upgrade(req, socket, head, tenant, valid) {
    const { record, service } = await this.scope(tenant, valid)
    if (record.closing || this.closed || !valid()) throw new AuthError(401, 'unauthenticated')
    if (socket.destroyed) return
    const expiry = setTimeout(() => socket.destroy(), Math.max(0, tenant.expires - Date.now()))
    expiry.unref()
    socket.once('close', () => clearTimeout(expiry))
    service.upgrade(req, socket, head)
  }

  revoke(id) {
    const record = this.scopes.get(id)
    if (!record) return
    record.closing ??= record.opening.then(async service => {
      for (const response of record.responses) response.destroy()
      await service.dispose()
    }, () => {
      this.warn('tenant_scope_start_failed')
    }).catch(() => {
      this.warn('tenant_scope_cleanup_failed')
      throw new AuthError(503, 'tenant_scope_cleanup_failed')
    }).then(() => {
      this.scopes.delete(id)
    })
    void record.closing.catch(() => {
      // Keep the failed closing record in place so another scope cannot open over it.
    })
    return record.closing
  }

  async dispose() {
    this.closed = true
    const outcomes = await Promise.allSettled(Array.from(this.scopes.keys(), id => this.revoke(id)))
    if (outcomes.some(outcome => outcome.status === 'rejected')) {
      throw new AuthError(503, 'tenant_scope_cleanup_failed')
    }
  }
}
