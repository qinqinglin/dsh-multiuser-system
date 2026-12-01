/**
 * Login-gate store: overlay phase while the client probes `/__gw/status`.
 * Session cookies live on the gateway; this store is not persisted.
 */
import { defineStore } from '@deepseek-ai/dsh-client-store'
import { type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'

/** Overlay phase: probing the gateway, showing the form, or uncovering the shell. */
export type LoginGatePhase = 'checking' | 'login' | 'open'

/** Visible card: sign-in or self-service register. */
export type LoginGateView = 'login' | 'register'

/** Viewing state for the login overlay. */
export interface LoginGateState {
  /** Current overlay phase. */
  phase: LoginGatePhase
  /** Login vs register card while the overlay is shown. */
  view: LoginGateView
  /** Last gateway error shown on the form, if any. */
  error: string | null
}

/** Declared action shape giving the exported factory a stable return type. */
type LoginGateActions = {
  showLogin: (draft: LoginGateState) => void
  showRegister: (draft: LoginGateState) => void
  open: (draft: LoginGateState) => void
  setError: (draft: LoginGateState, error: string) => void
}

/**
 * Declare the login-gate store handle.
 * @returns the store handle (the framework instantiates one instance per entry).
 */
export function createLoginGateStore(): EngineStoreHandle<LoginGateState, LoginGateActions> {
  return defineStore({
    init: (): LoginGateState => ({ phase: 'checking', view: 'login', error: null }),
    actions: {
      showLogin: (d) => { d.phase = 'login'; d.view = 'login'; d.error = null },
      showRegister: (d) => { d.phase = 'login'; d.view = 'register'; d.error = null },
      open: (d) => { d.phase = 'open'; d.error = null },
      setError: (d, error: string) => { d.error = error },
    },
  })
}
