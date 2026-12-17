/** Read validated private CAE mappings published by atomic rename. */

import { readFileSync, statSync } from 'node:fs'
import { resolveCaeBackends } from './config.mjs'

/** Compare the routing and credential for one tenant without exposing the credential. */
export function sameCaeBackend(left, right) {
  return left?.endpoint === right?.endpoint && left?.apiKey === right?.apiKey
}

/** Open a required mapping file. Keep the last valid snapshot on subsequent read errors. */
export function openCaeBackends(file) {
  let snapshot
  let failed = false
  function refresh() {
    const { dev, ino, mtimeNs, ctimeNs } = statSync(file, { bigint: true })
    const revision = `${dev}:${ino}:${mtimeNs}:${ctimeNs}`
    if (snapshot?.revision !== revision) {
      const entries = resolveCaeBackends(JSON.parse(readFileSync(file, 'utf8')))
      snapshot = { revision, entries }
    }
    failed = false
    return snapshot.entries
  }

  try { refresh() }
  catch { throw Error('multiuser: cannot load DSH_CAE_BACKENDS_FILE') }
  return () => {
    try { return refresh() }
    catch {
      if (!failed) console.warn('multiuser: cannot refresh DSH_CAE_BACKENDS_FILE; retaining the previous mappings')
      failed = true
      return snapshot.entries
    }
  }
}
