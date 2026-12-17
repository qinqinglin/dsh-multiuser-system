/** Persist editable settings for one tenant and recompose its Loader. */

import { readFile, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

export const sharedModelKey = 'BELLAI_LOCAL_MODEL_API_KEY'
const defaultModel = 'agent-default-model'
const editableEntries = new Set(['llm-pi-ai', 'permission', 'agent-preset-registry', defaultModel])
const formEntries = new Set([...editableEntries, 'llm-deepseek', 'dsh-ears'])

function validatePlain(value) {
  if (value === null || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    if (['__jsExpr', '__proto__', 'constructor', 'prototype'].includes(key)) {
      throw new Error('Unsupported key in tenant settings')
    }
    validatePlain(child)
  }
}

/** Load account settings and serialize changes through persistence and Loader reconciliation. */
export async function tenantSettings(dir, patches, defaults, { reconcileProfilePatches, writeFileAtomic, managedModels }) {
  const path = join(dir, 'settings.json')
  let saved = {}
  try {
    if (!(await lstat(path)).isFile()) throw new Error('Tenant settings must be a regular file')
    saved = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid tenant settings file')
  let updates = Promise.resolve()
  let closed = false

  const config = (id, override) => {
    const inherited = defaults[id]
    if (!editableEntries.has(id) || override === null || typeof override !== 'object' || Array.isArray(override)) {
      throw new Error('Invalid tenant settings entry')
    }
    validatePlain(override)
    if (id === 'llm-pi-ai') {
      const personal = override.providers ?? {}
      if (personal === null || typeof personal !== 'object' || Array.isArray(personal)) throw new Error('Invalid model providers')
      const providers = {}
      for (const [name, provider] of Object.entries(personal)) {
        if (name === 'bellai' || provider === null || typeof provider !== 'object' || Array.isArray(provider)
          || provider.apiKeyEnv === sharedModelKey) throw new Error('The shared BellAI provider is managed by the deployment')
        providers[name] = {
          ...provider,
          apiKeyEnv: provider.apiKeyEnv ?? name.toUpperCase().replace(/[^A-Z0-9]+/gu, '_') + '_API_KEY',
        }
        if (providers[name].apiKeyEnv === sharedModelKey) throw new Error('The shared BellAI credential is reserved')
      }
      return { ...inherited, providers: { ...inherited.providers, ...providers } }
    }
    const keys = id === 'permission' ? ['defaultPreset'] : id === 'agent-preset-registry' ? ['selectedDefault'] : ['provider', 'model', 'reasoningEffort']
    if (Object.keys(override).some(key => !keys.includes(key))) throw new Error('Unsupported tenant settings field')
    if (id === 'permission' && override.defaultPreset !== undefined && !Object.hasOwn(inherited.presets, override.defaultPreset)) {
      throw new Error('Unknown workspace permission preset')
    }
    return { ...inherited, ...override }
  }

  const managed = id => managedModels && id === 'llm-pi-ai'
  const applies = (id, override, values) => {
    if (managed(id)) return false
    if (!managedModels || id !== defaultModel || override?.provider === undefined) return true
    // A selection may predate the switch to deployment-managed providers.
    const { provider } = override
    return provider === defaults[defaultModel].provider
      || Object.hasOwn(defaults['llm-pi-ai'].providers, provider)
      || !Object.hasOwn(values['llm-pi-ai']?.providers ?? {}, provider)
  }
  const compose = values => [...patches, ...Object.entries(values)
    .filter(([id, override]) => applies(id, override, values)).map(([id, override]) => ({ id, config: config(id, override) }))]
  return {
    path,
    inherited: id => defaults[id],
    read: id => applies(id, saved[id], saved) ? saved[id] : undefined,
    compose: () => compose(saved),
    edit(operation) {
      const pending = updates.then(() => {
        if (closed) throw new Error('Tenant settings are closed')
        return operation()
      })
      updates = pending.then(() => {}, () => {})
      return pending
    },
    close() {
      closed = true
      return updates
    },
    async write(ctx, id, override) {
      if (managed(id)) throw new Error('This setting is managed by the deployment')
      const previous = saved
      const next = { ...previous }
      if (Object.keys(override).length > 0) next[id] = override
      else delete next[id]
      if (isDeepStrictEqual(previous, next)) return
      const updated = compose(next)
      const persist = value => writeFileAtomic(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
      await persist(next)
      try {
        await reconcileProfilePatches(ctx, updated, 'shared tenant', [id])
        saved = next
      } catch (error) {
        await persist(previous)
        await reconcileProfilePatches(ctx, compose(previous), 'shared tenant', [id])
        throw error
      }
    },
  }
}

function configEditor(ConfigEditor) {
  return class TenantConfigEditor extends ConfigEditor {
    constructor(ctx) {
      super(ctx)
      this.owner = ctx
      this.settings = ctx.tenantSettings
    }

    get documentPath() { return this.settings.path }

    configuration() {
      return this.entries().filter(entry => formEntries.has(entry.options.id)).map(entry => ({
        entry,
        inherited: structuredClone(this.settings.inherited(entry.options.id) ?? entry.options.config ?? {}),
        override: structuredClone(this.settings.read(entry.options.id) ?? {}),
      }))
    }

    edit(entry, change) {
      const id = entry.options.id
      return this.settings.edit(async () => {
        if (!editableEntries.has(id)) throw new Error('This setting is managed by the deployment')
        if (this.entries().find(row => row.options.id === id) !== entry) throw new Error('Configuration entry has changed')
        const inherited = this.settings.inherited(id)
        const next = change(structuredClone(entry.options.config ?? {}), structuredClone(inherited))
        const override = id === defaultModel ? next
          : Object.fromEntries(Object.entries(next).filter(([key, value]) => !isDeepStrictEqual(value, inherited[key])))
        if (id === 'llm-pi-ai') {
          const providers = next.providers ?? {}
          if (!isDeepStrictEqual(providers.bellai, inherited.providers.bellai)) throw new Error('The shared BellAI provider is managed by the deployment')
          override.providers = Object.fromEntries(Object.entries(providers).filter(([name]) => name !== 'bellai'))
          if (Object.keys(override.providers).length === 0) delete override.providers
        }
        await this.settings.write(this.owner.root, id, override)
      })
    }
  }
}

/** Compose the normal settings forms over the tenant's private config editor. */
export async function apply(ctx) {
  const host = ctx.multiuserHost
  await ctx.plugin(configEditor(host.editor.default))
  await ctx.plugin(host.settings.default)
}
