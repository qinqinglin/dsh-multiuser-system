/** Associate the drawing receipt's backend project with the current tenant. */

import { engineeringEndpoint } from './engineering-http.mjs'

/**
 * Resolve the same drawing backend selected by the Artisan preset.
 * @param {object} env - Deployment environment.
 * @returns {string} Validated HTTP(S) drawing service base URL.
 */
export function drawingEndpoint(env) {
  return engineeringEndpoint(env.DSH_ENGINEERING_DRAWING_ENDPOINT ?? env.DSH_MECHANICAL_PROVIDER_TARGET_URL
    ?? env.DSH_MECHANICAL_PROVIDER_URL ?? 'http://127.0.0.1:7000')
}

/**
 * Authorize read-only resources belonging to the current tenant's drawing projects.
 * @param {{has(id: string): boolean}} projects - Tenant-owned project registry.
 * @param {URL} url - Browser request URL, retaining its read capability.
 * @param {string} method - HTTP request method.
 * @returns {{kind: 'artifact' | 'preview' | 'currentcad'} | undefined} Resource kind, or no access.
 */
export function drawingResource(projects, url, method) {
  if (!['GET', 'HEAD'].includes(method) || url.hash || url.searchParams.size !== 1
    || !url.searchParams.get('token')) return undefined
  const match = url.pathname.match(/^\/mechanical\/api\/v1\/engineering-drawings\/([\w-]+)\/(.+)$/u)
  if (!match || !projects.has(match[1])) return undefined
  if (/^(?:artifacts|revisions)\/[1-9]\d*\/(?:drawing\.(?:png|svg|dxf|pdf)|svg|dxf|pdf|thumbnail|preview)$/u.test(match[2])) {
    return { kind: 'artifact' }
  }
  const viewer = match[2].match(/^(preview|currentcad)\/[1-9]\d*$/u)
  return viewer ? { kind: viewer[1] } : undefined
}

export const inject = ['tools', 'systemPrompt', 'sessionQuery', 'multiuserHost', 'tenantDrawingProjects']

/**
 * Check the selected BellAI service credential or a legacy drawing credential.
 * @param {object} env - Deployment environment using the drawing preset's client selection.
 * @returns {boolean} Whether drawing credentials are configured.
 */
export function drawingCredentialsAvailable(env) {
  const clientId = env.BELLAI_DSH_CLIENT_ID ?? env.BELLAI_SKILL_SERVICE_CLIENT_ID ?? 'dsh-web'
  const serviceKey = env.BELLAI_DSH_SERVICE_KEY ?? JSON.parse(env.BELLAI_SERVICE_KEYS ?? '{}')[clientId] ?? ''
  const legacyKey = env.ENGINEERING_DRAWING_API_KEY ?? env.DSH_ENGINEERING_DRAWING_API_KEY ?? ''
  return Boolean(serviceKey.trim() || legacyKey.trim())
}

export function apply(ctx, config) {
  ctx.multiuserHost.drawing.apply({
    get: key => ctx.get(key), systemPrompt: ctx.systemPrompt, sessionQuery: ctx.sessionQuery,
    tools: { register(definition) {
      ctx.tools.register({ ...definition, async execute(args, exec) {
        const receipt = await definition.execute(args, exec)
        if (definition.name !== 'analyze_engineering_model') await ctx.tenantDrawingProjects.remember(receipt.projectId)
        return receipt
      } })
    } },
  }, config)
}
