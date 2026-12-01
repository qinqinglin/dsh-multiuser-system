/**
 * Multi-user sign-in overlay and General-settings logout row.
 */
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { LoginGate } from './LoginGate.tsx'
import { LogoutRow } from './LogoutRow.tsx'
import { createLoginGateStore } from './stores.ts'
import { en, zh, type LoginGateKey } from './locales.ts'
import { createGatewayFeatures } from './gatewayFeatures.ts'
export type { BellUserFeatureAccess, BellUserFeatures } from './gatewayFeatures.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Gateway authentication copy. */
    login: LoginGateKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'login'

/** Required services: the slot registry and the login-gate copy. */
export const inject = ['slots', 'locale']

/**
 * Client plugin body: register gateway authentication copy and UI occupants.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  const features = createGatewayFeatures()
  ctx.effect(() => ctx.reflect.provide('bellUserFeatures', features.source), 'ui-login-gate: account permissions')
  ctx.effect(features.mount, 'ui-login-gate: refresh account permissions')
  ctx.inject(['connection'], (scope) => {
    const { state } = scope.get('connection') as ConnectionHandle
    scope.effect(() => state.subscribe(() => {
      const next = state.getSnapshot()
      if (next === 'connecting' || next === 'disconnected') features.verifySession()
    }), 'ui-login-gate: verify session on connection loss')
  })
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-login-gate: dictionaries')
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'login-gate',
    order: -1000,
    locale: NS,
    store: createLoginGateStore,
    inject: () => ({
      checkGateway: features.checkGateway,
      verifySession: features.verifySession,
      hooks: { sessionExpired: features.expired },
    }),
  }, LoginGate))
  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'logout',
    order: 1000,
    locale: NS,
  }, LogoutRow))
}
