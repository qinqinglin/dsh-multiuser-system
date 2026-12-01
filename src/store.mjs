import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, lstatSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isPhone, workspaceDirectoryName } from './account.mjs'

const SCHEMA_VERSION = 3
export const legacySessionVersionColumn = 'bell_version'
const digest = value => createHash('sha256').update(value).digest('hex')
export const isUuid = value => typeof value === 'string'
  && /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/iu.test(value)
export const ticket = () => randomBytes(32).toString('base64url')
export const isTicket = value => typeof value === 'string' && /^[\w-]{43}$/u.test(value)

export class AuthError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

function directory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const stat = lstatSync(path)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('tenant directory is not a real directory')
  return realpathSync(path)
}

/** Owns local identity bindings and revocable browser tickets. */
export class TenantStore {
  constructor(stateRoot, workspaceRoot) {
    this.workspaces = directory(workspaceRoot)
    this.homes = directory(join(directory(stateRoot), 'homes'))
    this.db = new DatabaseSync(join(realpathSync(stateRoot), 'tenants.sqlite'))
    try {
      this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE;')
      const { user_version: version } = this.db.prepare('PRAGMA user_version').get()
      if (version > SCHEMA_VERSION) throw Error('unsupported tenant database version')
      if (version === 0) this.db.exec(
        'CREATE TABLE tenants(id TEXT PRIMARY KEY, phone TEXT UNIQUE NOT NULL, bell_id TEXT UNIQUE NOT NULL, '
        + 'workspace TEXT UNIQUE, home TEXT UNIQUE, blocked INTEGER NOT NULL DEFAULT 0);'
        + 'CREATE TABLE browser_sessions(hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), expires INTEGER NOT NULL);'
        + 'CREATE INDEX sessions_by_tenant ON browser_sessions(tenant_id);',
      )
      if (version === 2) this.db.exec('ALTER TABLE browser_sessions DROP COLUMN ' + legacySessionVersionColumn)
      if (version < SCHEMA_VERSION) this.db.exec('PRAGMA user_version=' + SCHEMA_VERSION)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  close() { this.db.close() }
  byPhone(phone) { return this.db.prepare('SELECT * FROM tenants WHERE phone=?').get(phone) }

  ensure(identity) {
    if (typeof identity.phone !== 'string' || !isUuid(identity.id)) throw new AuthError(502, 'identity_invalid')
    const id = identity.id.toLowerCase()
    this.db.prepare('INSERT INTO tenants(id,phone,bell_id) VALUES(?,?,?) ON CONFLICT(phone) DO NOTHING')
      .run(randomUUID(), identity.phone, id)
    const record = this.byPhone(identity.phone)
    if (record.bell_id !== id) throw new AuthError(409, 'identity_conflict')
    if (record.blocked) throw new AuthError(403, 'account_disabled')
    if (record.workspace !== null) {
      if (realpathSync(record.workspace) !== record.workspace || realpathSync(record.home) !== record.home) {
        throw new AuthError(503, 'workspace_unavailable')
      }
      return record
    }
    const workspaceParent = join(this.workspaces, workspaceDirectoryName(record.phone))
    if (directory(workspaceParent) !== workspaceParent) throw new AuthError(503, 'workspace_unavailable')
    const workspace = join(workspaceParent, 'workspace')
    const home = join(this.homes, record.id)
    if (directory(workspace) !== workspace || directory(home) !== home) {
      throw new AuthError(503, 'workspace_unavailable')
    }
    this.db.prepare('UPDATE tenants SET workspace=?,home=? WHERE id=? AND workspace IS NULL').run(workspace, home, record.id)
    return this.byPhone(identity.phone)
  }

  /** Import one operator-verified Bell identity and its approved existing directories. */
  importOne(identity, workspace, home) {
    if (!isPhone(identity.phone) || !isUuid(identity.id)) throw Error('invalid migration identity')
    const paths = [workspace, home].map(path => {
      const actual = realpathSync(path)
      if (actual !== resolve(path) || !lstatSync(actual).isDirectory()) throw Error('invalid migration directory')
      return actual
    })
    const existing = this.byPhone(identity.phone)
    const id = identity.id.toLowerCase()
    if (existing) {
      if (existing.bell_id !== id || existing.workspace !== paths[0] || existing.home !== paths[1]) {
        throw Error('migration conflicts with an existing tenant')
      }
      return
    }
    this.db.prepare('INSERT INTO tenants(id,phone,bell_id,workspace,home) VALUES(?,?,?,?,?)')
      .run(randomUUID(), identity.phone, id, ...paths)
  }

  issue(tenant, expires) {
    const token = ticket()
    this.db.prepare('DELETE FROM browser_sessions WHERE expires<=?').run(Date.now())
    this.db.prepare('INSERT INTO browser_sessions(hash,tenant_id,expires) VALUES(?,?,?)')
      .run(digest(token), tenant.id, expires)
    return token
  }

  session(token) {
    if (!isTicket(token)) return undefined
    const row = this.db.prepare(
      'SELECT t.*,s.hash,s.expires FROM browser_sessions s JOIN tenants t ON t.id=s.tenant_id '
      + 'WHERE s.hash=? AND s.expires>? AND t.blocked=0 AND t.workspace IS NOT NULL',
    ).get(digest(token), Date.now())
    return row
  }

  revoke(tenantId) {
    this.db.prepare('DELETE FROM browser_sessions WHERE tenant_id=?').run(tenantId)
  }

  syncAccount(phone, state) {
    const tenant = this.byPhone(phone)
    if (!tenant) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (state.previousId !== undefined) {
        const id = state.id.toLowerCase()
        const previousId = state.previousId.toLowerCase()
        if (tenant.bell_id !== previousId && tenant.bell_id !== id) throw new AuthError(409, 'identity_conflict')
        this.db.prepare('UPDATE tenants SET bell_id=? WHERE id=?').run(id, tenant.id)
      } else if (tenant.bell_id !== state.id.toLowerCase()) throw new AuthError(409, 'identity_conflict')
      if (state.disabled !== undefined) {
        this.db.prepare('UPDATE tenants SET blocked=? WHERE id=?').run(Number(state.disabled), tenant.id)
      }
      this.revoke(tenant.id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
}
