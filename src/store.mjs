import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, lstatSync, realpathSync, readFileSync } from 'node:fs'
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
  constructor(status, code, options) {
    super(code, options)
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

/** Inspect an account directory without following links or creating it. */
function accountDirectory(path) {
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat || (stat.isDirectory() && realpathSync(path) === path)) return stat
    throw new AuthError(503, 'workspace_unavailable')
  } catch (error) {
    if (error instanceof AuthError) throw error
    throw new AuthError(503, 'workspace_unavailable', { cause: error })
  }
}

/** Owns local identity bindings and revocable browser tickets. */
export class TenantStore {
  constructor(stateRoot, workspaceRoot, { workspaceLayout = 'split', legacyUnixUserPrefix } = {}) {
    this.workspaces = directory(workspaceRoot)
    const state = directory(stateRoot)
    this.accountLayout = workspaceLayout === 'account'
    this.legacyUnixUserPrefix = legacyUnixUserPrefix
    this.homes = this.accountLayout ? this.workspaces : directory(join(state, 'homes'))
    this.db = new DatabaseSync(join(state, 'tenants.sqlite'))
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
  byBellId(id) { return this.db.prepare('SELECT * FROM tenants WHERE bell_id=?').get(id.toLowerCase()) }

  /** Reject registration for an account with an existing directory or a legacy Linux user. */
  checkRegistration(account) {
    if (!this.accountLayout) return
    const home = join(this.workspaces, workspaceDirectoryName(account))
    if (accountDirectory(home) || this.legacyUid(account, home) !== undefined) {
      throw new AuthError(409, 'account_directory_conflict')
    }
  }

  /** Resolve the UID of the existing local Linux account with this exact Home. */
  legacyUid(account, home) {
    if (this.legacyUnixUserPrefix === undefined || !isPhone(account)) return undefined
    const user = this.legacyUnixUserPrefix + account
    try {
      for (const line of readFileSync('/etc/passwd', 'utf8').split('\n')) {
        const [name, , uid, , , path] = line.split(':')
        if (name !== user) continue
        if (path !== home || !/^\d+$/u.test(uid) || Number(uid) === 0) {
          throw new AuthError(409, 'account_directory_conflict')
        }
        return Number(uid)
      }
    } catch (error) {
      if (error instanceof AuthError) throw error
      throw new AuthError(503, 'workspace_unavailable', { cause: error })
    }
  }

  /** Attach a verified old phone to its intact directory before allocating a new Home. */
  adoptAccountHome(account, id, home, registering) {
    if (registering) this.checkRegistration(account)
    const existing = accountDirectory(home)
    const uid = this.legacyUid(account, home)
    if (!existing) {
      if (uid !== undefined) throw new AuthError(503, 'workspace_unavailable')
      return
    }
    if (!isPhone(account) || (this.legacyUnixUserPrefix !== undefined && (uid === undefined || existing.uid !== uid))) {
      throw new AuthError(409, 'account_directory_conflict')
    }
    const workspace = join(home, 'workspace')
    const workspaceStat = accountDirectory(workspace)
    if (!workspaceStat || (uid !== undefined && workspaceStat.uid !== uid)) {
      throw new AuthError(503, 'workspace_unavailable')
    }
    this.db.prepare('INSERT INTO tenants(id,phone,bell_id,workspace,home) VALUES(?,?,?,?,?) ON CONFLICT(phone) DO NOTHING')
      .run(randomUUID(), account, id, workspace, home)
  }

  ensure(identity, { registering = false } = {}) {
    if (typeof identity.phone !== 'string' || !isUuid(identity.id)) throw new AuthError(502, 'identity_invalid')
    const id = identity.id.toLowerCase()
    const workspaceParent = join(this.workspaces, workspaceDirectoryName(identity.phone))
    if (this.accountLayout && !this.byPhone(identity.phone)) {
      this.adoptAccountHome(identity.phone, id, workspaceParent, registering)
    }
    this.db.prepare('INSERT INTO tenants(id,phone,bell_id) VALUES(?,?,?) ON CONFLICT(phone) DO NOTHING')
      .run(randomUUID(), identity.phone, id)
    const record = this.byPhone(identity.phone)
    if (record.bell_id !== id) throw new AuthError(409, 'identity_conflict')
    if (record.blocked) throw new AuthError(403, 'account_disabled')
    if (record.workspace !== null) {
      if (!accountDirectory(record.workspace) || !accountDirectory(record.home)) {
        throw new AuthError(503, 'workspace_unavailable')
      }
      return record
    }
    if (directory(workspaceParent) !== workspaceParent) throw new AuthError(503, 'workspace_unavailable')
    const workspace = join(workspaceParent, 'workspace')
    const home = this.accountLayout ? workspaceParent : join(this.homes, record.id)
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
