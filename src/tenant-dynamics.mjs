/** Register the shipped robot tools with model references owned by this tenant. */

import { randomUUID } from 'node:crypto'
import { extname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SaxesParser } from 'saxes'
import { artifactUrl, engineeringEndpoint, engineeringPost } from './engineering-http.mjs'

const maxUrdfBytes = 1024 * 1024
const structural = new Set('robot link inertial mass inertia origin joint parent child axis limit dynamics mimic safety_controller calibration'.split(' '))
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function structuralUrdf(source) {
  if (typeof source !== 'string' || Buffer.byteLength(source) > maxUrdfBytes) throw new Error('Supply a URDF of at most 1 MiB')
  const parser = new SaxesParser({ xmlns: true })
  const chunks = []
  let depth = 0
  let skipped = 0
  parser.on('doctype', () => { throw new Error('URDF document types are unavailable') })
  parser.on('processinginstruction', () => { throw new Error('URDF processing instructions are unavailable') })
  parser.on('opentag', tag => {
    if (++depth > 64) throw new Error('URDF is too deeply nested')
    if (depth === 1 && (tag.name !== 'robot' || tag.uri)) throw new Error('URDF root must be robot')
    if (skipped || tag.uri || !structural.has(tag.name)) { skipped++; return }
    chunks.push(`<${tag.name}`)
    for (const attr of Object.values(tag.attributes)) {
      if (attr.uri || /^(file|filename|src|href|url)$/iu.test(attr.name)) continue
      chunks.push(` ${attr.name}="${escape(attr.value)}"`)
    }
    chunks.push('>')
  })
  parser.on('closetag', tag => {
    depth--
    if (skipped) { skipped--; return }
    chunks.push(`</${tag.name}>`)
  })
  parser.write(source).close()
  return chunks.join('')
}

export const inject = ['tools', 'systemPrompt', 'fs', 'workingDirectory', 'multiuserHost', 'tenantDynamicsModels']

const solveRoutes = {
  model_inspect: ['/dynamics/inspect', []],
  dynamics_solve: ['/dynamics/solve', ['mode', 'q', 'force', 'frame_name', 'tau', 'duration', 'dt', 'max_steps']],
  kinematics_solve: ['/dynamics/kinematics/solve', ['mode', 'q', 'target_position', 'q0', 'frame_name']],
}

export function apply(ctx, config) {
  const endpoint = engineeringEndpoint(config.endpoint)
  const models = ctx.tenantDynamicsModels
  const post = (path, body, exec) => engineeringPost(endpoint, path, body, exec.signal, config.timeoutMs)

  async function load(urdf, exec) {
    const clean = structuralUrdf(urdf)
    const data = await post('/dynamics/model/load', { urdf: clean }, exec)
    if (!data.model_info || typeof data.model_info !== 'object') throw new Error('Dynamics service did not return robot model information')
    const id = randomUUID()
    if (models.size >= config.maxModels) models.delete(models.keys().next().value)
    models.set(id, clean)
    return { model_id: id, model_info: data.model_info }
  }

  async function loadPath(path, exec) {
    if (path.startsWith('file:')) path = fileURLToPath(path)
    if (extname(path).toLowerCase() !== '.urdf' || (!isAbsolute(path) && /^[a-z][a-z+.-]*:/iu.test(path))) {
      throw new Error('Choose a .urdf file inside the current workspace')
    }
    const cwd = exec.agent ? await ctx.workingDirectory.ensure(exec.agent, exec.signal) : undefined
    const target = await ctx.fs.resolve(path, { cwd, signal: exec.signal })
    const bytes = await ctx.fs.readBytes(target, exec.signal, maxUrdfBytes + 1)
    return load(new TextDecoder('utf-8', { fatal: true }).decode(bytes), exec)
  }

  function ownedModel(args) {
    if (args.model_id === undefined) return structuralUrdf(args.urdf)
    const urdf = models.get(args.model_id)
    if (!urdf) throw new Error('This model ID is unavailable in the current tenant; load the URDF again')
    return urdf
  }

  const tools = { register(definition) {
    const { name } = definition
    function validated(execute) {
      return (args, exec) => {
        const { validateJsonSchemaValue, ToolArgsError } = ctx.multiuserHost.tools
        const issues = validateJsonSchemaValue(definition.parameters, args, '')
        if (issues.length) throw new ToolArgsError(issues)
        return execute(args, exec)
      }
    }
    if (name === 'model_load') {
      ctx.tools.register({ ...definition, execute: validated((args, exec) => load(args.urdf, exec)) })
    } else if (name === 'model_load_url') {
      ctx.tools.register({ ...definition, description: 'Load a URDF file from the current workspace and return a model ID.',
        parameters: { ...definition.parameters, properties: { urdf_url: { type: 'string', description: 'Workspace .urdf path or a file URL inside this workspace' } } },
        execute: validated((args, exec) => loadPath(args.urdf_url, exec)) })
    } else if (Object.hasOwn(solveRoutes, name)) {
      const [path, fields] = solveRoutes[name]
      ctx.tools.register({ ...definition, execute: validated(async (args, exec) => {
        const body = Object.fromEntries(fields.filter(key => args[key] !== undefined).map(key => [key, args[key]]))
        if (name === 'dynamics_solve' && args.mode === 'forward_dynamics') {
          const duration = args.duration ?? 2
          const step = args.dt ?? 0.01
          if (duration <= 0 || step <= 0 || duration / step > 100000) throw new Error('Forward dynamics requires positive time parameters and at most 100,000 integration steps')
        }
        const data = await post(path, { ...body, urdf: ownedModel(args) }, exec)
        if (!Array.isArray(data.files)) return data
        const task = typeof data.task_id === 'string' && /^[a-z0-9_-]+$/iu.test(data.task_id) ? data.task_id : ''
        const base = new URL(endpoint)
        const prefix = `/dynamics/tasks/${task}/files/`
        const files = data.files.flatMap(file => {
          const url = artifactUrl(file, endpoint)
          if (!url || !task) return []
          const parsed = new URL(url)
          if (parsed.origin !== base.origin) return []
          const mounted = base.pathname.replace(/\/$/u, '') + prefix
          if (parsed.pathname.startsWith(mounted)) return [parsed.href]
          if (!parsed.pathname.startsWith(prefix)) return []
          parsed.pathname = base.pathname.replace(/\/$/u, '') + parsed.pathname
          return [parsed.href]
        })
        return { ...data, files }
      }) })
    }
  } }
  ctx.multiuserHost.dynamics.registerDynamicsTools({ tools, systemPrompt: { section() {} } })
  ctx.systemPrompt.section({ name: 'shared-dynamics', order: 112, text: '使用 model_load 加载 URDF 文本，或用 model_load_url 读取当前工作区的 .urdf 文件。使用返回的模型 ID 调用 model_inspect、dynamics_solve 或 kinematics_solve。ID 只在当前租户运行期间有效。' })
}
