import { readFileSync, realpathSync, lstatSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { TenantStore, isUuid } from './store.mjs'
import { isPhone } from './account.mjs'

/** Import operator-verified BellAI account bindings from a named dsh migration profile. */
export function apply(_ctx, config) {
  const { input, legacyRoot, stateRoot, workspaceRoot, commit } = config
  if (![input, legacyRoot, stateRoot, workspaceRoot].every(value => typeof value === 'string' && isAbsolute(value))) {
    throw Error('tenant migration requires absolute paths')
  }
  const root = realpathSync(legacyRoot)
  const rows = JSON.parse(readFileSync(input, 'utf8'))
  if (!Array.isArray(rows)) throw Error('tenant migration input must be an array')
  const seenPhones = new Set()
  const seenUsers = new Set()
  const approved = rows.map(row => {
    if (!isPhone(row?.phone) || !isUuid(row?.userId) || Object.keys(row).some(key => !['phone', 'userId'].includes(key))) {
      throw Error('tenant migration accepts only verified phone and userId pairs')
    }
    if (seenPhones.has(row.phone) || seenUsers.has(row.userId.toLowerCase())) throw Error('duplicate tenant migration identity')
    seenPhones.add(row.phone)
    seenUsers.add(row.userId.toLowerCase())
    const home = join(root, row.phone)
    const workspace = join(home, 'workspace')
    for (const candidate of [home, workspace]) {
      const relativePath = relative(root, candidate)
      if (relativePath.startsWith('..' + sep) || realpathSync(candidate) !== resolve(candidate)
        || !lstatSync(candidate).isDirectory()) throw Error('invalid legacy directory')
    }
    return { identity: { id: row.userId, phone: row.phone }, home, workspace }
  })
  if (commit === true) {
    const store = new TenantStore(stateRoot, workspaceRoot)
    try {
      store.db.exec('BEGIN IMMEDIATE')
      try {
        for (const entry of approved) store.importOne(entry.identity, entry.workspace, entry.home)
        store.db.exec('COMMIT')
      } catch (error) {
        store.db.exec('ROLLBACK')
        throw error
      }
    } finally { store.close() }
  }
  console.log('multiuser migration: ' + approved.length + ' verified mappings' + (commit === true ? ' applied' : ' checked'))
}
