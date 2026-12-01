/** Shared ownership of the application root's inert state for blocking overlays. */

import { useEffect } from 'react'

interface InertLease {
  owners: number
  restore: boolean
}

const inertLeases = new WeakMap<HTMLElement, InertLease>()

/**
 * Keep this document's application root inert until every overlapping caller
 * has released it. The final release restores the value observed by the first
 * caller.
 * @returns nothing.
 */
export function useAppRootInert(): void {
  useEffect(() => {
    const appRoot = document.getElementById('root')
    if (appRoot === null) return

    const active = inertLeases.get(appRoot)
    if (active === undefined) {
      inertLeases.set(appRoot, { owners: 1, restore: appRoot.inert })
    } else {
      active.owners += 1
    }
    appRoot.inert = true

    return () => {
      const lease = inertLeases.get(appRoot)
      if (lease === undefined) return
      if (lease.owners > 1) {
        lease.owners -= 1
        return
      }
      inertLeases.delete(appRoot)
      appRoot.inert = lease.restore
    }
  }, [])
}
