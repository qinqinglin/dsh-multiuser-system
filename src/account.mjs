import { createHash } from 'node:crypto'

export const isPhone = value => typeof value === 'string' && /^1[3-9]\d{9}$/u.test(value)

/**
 * Choose a portable directory name for the exact account returned by BellAI.
 * @param {string} account - BellAI account name.
 * @returns {string} a single directory component.
 */
export function workspaceDirectoryName(account) {
  const portable = /^[a-z0-9_-]{1,64}$/u.test(account)
  const device = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/u.test(account)
  if (portable && !device) return account
  return '~' + createHash('sha256').update(account).digest('hex')
}

/** Derive the same owner and UUID as the standalone A2A external identity resolver. */
export function externalAccount(client, id) {
  if (typeof id !== 'string' || id.length === 0 || id.length > 256
    || id.trim() !== id || /[\x00-\x1f\x7f]/u.test(id)) return undefined
  const phone = 'external:' + createHash('sha256').update(JSON.stringify([client, id])).digest('hex')
  const hex = createHash('sha256').update(phone).digest('hex')
  return { phone, id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}` }
}
