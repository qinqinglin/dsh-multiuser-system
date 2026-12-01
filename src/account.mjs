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
