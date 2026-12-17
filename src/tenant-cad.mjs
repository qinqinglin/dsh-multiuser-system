/** Delegate parameterized CAD and CAE operations for tenant-owned projects. */

import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { engineeringEndpoint } from './engineering-http.mjs'

export const inject = ['multiuserHost', 'tools', 'systemPrompt', 'tenantCadProjects']
const projectId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/u
const projectFile = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/u
export const cadArtifacts = '/api/multiuser/cad-files'

/**
 * Resolve the backend for the exact account admitted by the gateway.
 * @param {Map<string, {endpoint: string, apiKey: string}> | undefined} backends - deployment account mapping.
 * @param {string} account - authenticated BellAI account name.
 * @returns {{endpoint: string, apiKey?: string} | undefined} backend, or no access for an unmapped account.
 */
export function resolveCadBackend(backends, account) {
  if (backends !== undefined) return backends.get(account)
  return {
    endpoint: engineeringEndpoint(process.env.DSH_CAE_ENDPOINT ?? 'http://127.0.0.1:18000'),
    apiKey: process.env.DSH_CAE_API_KEY,
  }
}

/**
 * Load the tenant's project ownership and bind it to the selected backend.
 * @param {string} dir - tenant profile directory.
 * @param {Function} writeFileAtomic - host atomic file writer.
 * @param {{endpoint: string, apiKey?: string} | undefined} backend - selected backend.
 * @returns {Promise<object>} ownership registry used by tools and download handlers.
 */
export async function openCadProjects(dir, writeFileAtomic, backend) {
  const ids = await openProjectIds(dir, 'cad', writeFileAtomic)
  return { ...ids, backend, get: id => ids.has(id) ? backend : undefined }
}

export async function openProjectIds(dir, category, writeFileAtomic) {
  const filename = join(dir, `${category}-projects.json`)
  let stored = []
  try {
    const info = await lstat(filename)
    if (!info.isFile() || info.nlink !== 1 || info.size > 512 * 1024) throw new Error(`Invalid ${category} project ownership file`)
    stored = JSON.parse(await readFile(filename, 'utf8'))
    if (!Array.isArray(stored) || !stored.every(id => typeof id === 'string' && projectId.test(id))) {
      throw new Error(`Invalid ${category} project ownership entries`)
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const ids = new Set(stored)
  let pending = Promise.resolve()
  return {
    has: id => ids.has(id),
    remember(id) {
      if (typeof id !== 'string' || !projectId.test(id)) throw new Error(`Invalid ${category} project ID`)
      const next = pending.then(async () => {
        if (ids.has(id)) return
        const content = JSON.stringify([...ids, id]) + '\n'
        if (Buffer.byteLength(content) > 512 * 1024) throw new Error(`${category} project ownership storage is full`)
        await writeFileAtomic(filename, content, { mode: 0o600, dirMode: 0o700 })
        ids.add(id)
      })
      pending = next.catch(() => {})
      return next
    },
  }
}

function links(value, project) {
  function rewrite(link) {
    const url = URL.parse(link, 'http://artifact.invalid')
    const match = url?.pathname.match(/(?:^|\/)files\/([^/]+)\/([^/]+)$/u)
    return match?.[1] === project && projectFile.test(match[2]) ? `${cadArtifacts}/${project}/${match[2]}` : undefined
  }
  const { files, preview, ...rest } = value
  function rewritePreview(link) {
    const url = URL.parse(link, 'http://artifact.invalid')
    const match = url?.pathname.match(/(?:^|\/)preview\/([^/]+)\/([^/]+)$/u)
    return match?.[1] === project && projectFile.test(match[2]) ? `/cae/preview/${project}/${match[2]}` : undefined
  }
  const previewPath = typeof preview === 'string' ? rewritePreview(preview) : undefined
  if (previewPath) rest.preview = previewPath
  if (Array.isArray(files)) return { ...rest, files: files.map(rewrite).filter(Boolean) }
  if (files && typeof files === 'object') {
    const mapped = Object.fromEntries(Object.entries(files).flatMap(([key, url]) => {
      const path = typeof url === 'string' ? (key === 'preview' ? rewritePreview(url) : rewrite(url)) : undefined
      return path === undefined ? [] : [[key, path]]
    }))
    return { ...rest, files: mapped }
  }
  return rest
}

export function apply(ctx, config) {
  if (config.enabled === false) return
  const native = ctx.multiuserHost[config.tool]
  const projects = ctx.tenantCadProjects
  const cad = config.tool === 'cad'
  const { validateJsonSchemaValue, ToolArgsError } = ctx.multiuserHost.tools
  native.apply({ systemPrompt: { section() {} }, tools: { register(definition) {
    const properties = { ...definition.parameters.properties }
    delete properties.script
    properties.operation = { ...properties.operation, enum: cad ? ['box', 'spur_gear', 'inspect_model'] : ['mesh', 'solve_static'] }
    const parameters = { ...definition.parameters, properties }
    ctx.tools.register({ ...definition, parameters,
      description: cad ? 'Create parameterized FreeCAD boxes and spur gears or inspect a model in the current tenant.' : 'Mesh or run static analysis for a CAD project created by the current tenant.',
      async execute(args, exec) {
        const violations = validateJsonSchemaValue(parameters, args, '')
        if (violations.length) throw new ToolArgsError(violations)
        if (!projects.backend) throw new Error('CAD/CAE is not configured for this account. Contact the deployment administrator.')
        if (args.project_id !== undefined && (!projectId.test(args.project_id) || !projects.has(args.project_id))) {
          throw new Error('CAD project is unavailable in the current tenant')
        }
        if (!cad && (!projectFile.test(args.input_file ?? 'model.step') || args.input_file?.includes('..')
          || (args.job_name !== undefined && !projectId.test(args.job_name)))) throw new Error('Choose a local project file and job name')
        if (cad && args.operation === 'inspect_model' && !args.project_id) throw new Error('Choose an existing CAD project')
        if (cad && args.operation === 'box' && !['length_mm', 'width_mm', 'height_mm'].every(key => Number.isFinite(args[key]) && args[key] > 0)) {
          throw new Error('Enter positive length, width and height in millimetres')
        }
        const result = await definition.execute(args, exec)
        const id = result.project_id
        if (typeof id !== 'string' || !projectId.test(id)
          || (args.project_id !== undefined && id !== args.project_id)) {
          throw new Error('CAD service returned an unexpected project ID')
        }
        await projects.remember(id)
        return links(result, id)
      },
    })
  } } }, { ...config, ...projects.backend })
  ctx.systemPrompt.section({ name: `shared-${config.tool}`, order: 111, text: cad
    ? 'Use cad_tool for parameterized boxes, spur gears and model inspection. Keep the returned project ID to use with cae_tool.'
    : 'Use cae_tool for mesh and static analysis of CAD projects owned by the current workspace account.' })
}

export function cadDownload(projects, path) {
  if (!path.startsWith(cadArtifacts + '/')) return undefined
  const [id, file, ...rest] = path.slice(cadArtifacts.length + 1).split('/')
  const project = projects.get(id)
  return project && rest.length === 0 && projectFile.test(file ?? '') && !file.includes('..') ? { ...project, id, file } : null
}

/** Authorize read-only CAE viewer requests for projects owned by this tenant. */
export function cadPreviewAllowed(projects, url, method) {
  if (!projects.backend || !['GET', 'HEAD'].includes(method)) return false
  const path = url.pathname
  const resource = path.match(/^\/cae\/(?:files|preview|preview-data)\/([^/]+)\/([^/]+)$/u)
  if (resource) return projects.has(resource[1]) && projectFile.test(resource[2]) && !resource[2].includes('..')
  const assembly = path.match(/^\/cae\/viewer\/(?:assembly-data|dimension-head)\/([^/]+)\/[a-f0-9]{64}(?:\/[A-Za-z0-9_.-]+)?$/u)
  if (assembly) return projects.has(assembly[1])
  if (/^\/cae\/viewer\/(?:assets|assembly|review)\/[A-Za-z0-9_./-]+$/u.test(path)
      || ['/cae/viewer/', '/cae/viewer/index.html'].includes(path)) {
    const project = url.searchParams.get('project')
    return project === null || (url.searchParams.getAll('project').length === 1 && projects.has(project))
  }
  return false
}
