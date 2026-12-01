/** Account capabilities resolved through the authenticated gateway. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import { AUTH_USER_ID_STORAGE_KEY, probeGateway, type GatewayProbe } from './gatewayAuth.ts'

type ModuleAccess = 'disabled' | 'use' | 'manage'

export interface BellUserFeatures {
  readonly agentPlaza: ModuleAccess
  readonly embodied: boolean
  readonly knowledge: ModuleAccess
  readonly workshop: ModuleAccess
}

export interface BellUserFeatureAccess extends HostObservable<BellUserFeatures | undefined> {
  /**
   * Install a contribution for each period during which its module is enabled.
   * @param module - permission controlling the contribution.
   * @param install - registration returning its disposer.
   * @returns disposer for the subscription and the installed contribution.
   */
  whenEnabled(module: keyof BellUserFeatures, install: () => () => void): () => void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    bellUserFeatures: BellUserFeatureAccess
  }
}

const FULL_ACCESS: BellUserFeatures = { agentPlaza: 'manage', embodied: true, knowledge: 'manage', workshop: 'manage' }
const NO_ACCESS: BellUserFeatures = { agentPlaza: 'disabled', embodied: false, knowledge: 'disabled', workshop: 'disabled' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAccessLevel(value: unknown): value is ModuleAccess {
  return value === 'disabled' || value === 'use' || value === 'manage'
}

function parseAccess(value: unknown, userId: string | null): BellUserFeatures {
  if (!isRecord(value) || (userId !== null && value.userId !== userId)) return NO_ACCESS
  if (!Object.hasOwn(value, 'features')) return FULL_ACCESS // Older BellAI permission responses.
  const features = value.features
  if (!isRecord(features) || typeof features.embodied !== 'boolean' || !isAccessLevel(features.knowledge)) {
    return NO_ACCESS
  }
  const oldPlaza = Object.hasOwn(features, 'agentPlaza') ? features.agentPlaza : true
  const agentPlaza = Object.hasOwn(features, 'agentPlazaAccess') ? features.agentPlazaAccess
    : oldPlaza === true ? 'manage' : oldPlaza === false ? 'disabled' : undefined
  const workshop = Object.hasOwn(features, 'workshop') ? features.workshop : FULL_ACCESS.workshop
  if (!isAccessLevel(agentPlaza) || !isAccessLevel(workshop)) return NO_ACCESS
  return { agentPlaza, embodied: features.embodied, knowledge: features.knowledge, workshop }
}

/** Keep one account permission snapshot per browser runtime. */
export function createGatewayFeatures(fetchFn: typeof fetch = fetch) {
  const snapshot = createSnapshotStore<BellUserFeatures | undefined>(undefined)
  const expired = createSnapshotStore(false)
  const lifetime = new AbortController()
  let probe: GatewayProbe | undefined
  let pendingCheck: Promise<GatewayProbe> | undefined
  let current: AbortController | undefined

  const refresh = async (): Promise<void> => {
    if (lifetime.signal.aborted || probe?.kind !== 'authenticated' || current !== undefined) return
    const { userId } = probe
    const controller = new AbortController()
    current = controller
    try {
      const response = await fetchFn('/bell-client/permissions', {
        cache: 'no-store', credentials: 'include', signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
      const value: unknown = response.ok ? await response.json() : null
      if (!controller.signal.aborted) snapshot.set(parseAccess(value, userId))
    } catch {
      if (!controller.signal.aborted) snapshot.set(NO_ACCESS)
    } finally {
      if (current === controller) current = undefined
    }
  }

  const checkGateway = (): Promise<GatewayProbe> => {
    if (lifetime.signal.aborted) return Promise.resolve({ kind: 'unavailable' })
    if (expired.getSnapshot()) return Promise.resolve({ kind: 'unauthenticated' })
    if (pendingCheck !== undefined) return pendingCheck
    pendingCheck = probeGateway(fetchFn, lifetime.signal).then((next) => {
      if (lifetime.signal.aborted) return next
      const wasAuthenticated = probe?.kind === 'authenticated'
      const sameAccount = probe?.kind === 'authenticated' && next.kind === 'authenticated'
        && probe.user === next.user && probe.userId === next.userId
      if (!sameAccount) {
        current?.abort()
        current = undefined
      }
      probe = next
      if (next.kind === 'authenticated') {
        if (!sameAccount) snapshot.set(undefined)
        void refresh()
      } else {
        if (wasAuthenticated) expired.set(true)
        snapshot.set(NO_ACCESS)
      }
      return next
    }).finally(() => { pendingCheck = undefined })
    return pendingCheck
  }

  const verifySession = (): void => {
    if (probe?.kind === 'authenticated') void checkGateway()
  }

  const source: BellUserFeatureAccess = {
    getSnapshot: () => snapshot.getSnapshot(),
    subscribe: listener => snapshot.subscribe(listener),
    whenEnabled(module, install) {
      let uninstall: (() => void) | undefined
      const update = (): void => {
        const access = snapshot.getSnapshot()?.[module]
        const enabled = access === true || access === 'use' || access === 'manage'
        if (enabled && uninstall === undefined) uninstall = install()
        if (!enabled && uninstall !== undefined) {
          uninstall()
          uninstall = undefined
        }
      }
      update()
      const unsubscribe = snapshot.subscribe(update)
      return () => {
        unsubscribe()
        uninstall?.()
      }
    },
  }
  return {
    source, expired, checkGateway, verifySession,
    mount() {
      if (typeof window === 'undefined') return () => {}
      const visibility = (): void => {
        if (document.visibilityState === 'visible') verifySession()
      }
      const storage = (event: StorageEvent): void => {
        if (event.key === AUTH_USER_ID_STORAGE_KEY || event.key === null) void checkGateway()
      }
      window.addEventListener('focus', verifySession)
      document.addEventListener('visibilitychange', visibility)
      window.addEventListener('storage', storage)
      return () => {
        lifetime.abort()
        current?.abort()
        window.removeEventListener('focus', verifySession)
        document.removeEventListener('visibilitychange', visibility)
        window.removeEventListener('storage', storage)
      }
    },
  }
}
