/** Expose the shipped stress tool through a fixed deployment endpoint. */

import { artifactUrl, engineeringEndpoint, engineeringPost } from './engineering-http.mjs'

export const inject = ['tools', 'systemPrompt', 'multiuserHost']
const loads = ['fx', 'fy', 'fz', 'mx', 'my', 'mz']

export function apply(ctx, config) {
  if (config.enabled === false) return
  const endpoint = engineeringEndpoint(config.endpoint)
  const tools = { register(definition) {
    if (definition.name !== 'simulate_stress') return
    ctx.tools.register({ ...definition, async execute(args, exec) {
      const { validateJsonSchemaValue, ToolArgsError } = ctx.multiuserHost.tools
      const issues = validateJsonSchemaValue(definition.parameters, args, '')
      if (issues.length) throw new ToolArgsError(issues)
      const body = Object.fromEntries(loads.map(name => [name, args[name]]))
      if (!loads.every(name => Number.isFinite(body[name]))) throw new Error('All six load components must be finite numbers')
      const data = await engineeringPost(endpoint, '/predict_by_loads', body, exec.signal, config.timeoutMs)
      const { max_stress_mpa, max_stress_coord, node_count, task_id, elapsed_sec } = data
      if (![max_stress_mpa, node_count, elapsed_sec].every(Number.isFinite) || typeof task_id !== 'string'
          || !Array.isArray(max_stress_coord) || max_stress_coord.length !== 3 || !max_stress_coord.every(Number.isFinite)) {
        throw new Error('Stress service returned incomplete results')
      }
      const coord = `(${max_stress_coord.join(', ')})`
      const field = artifactUrl(data.field_image_url, endpoint) ?? ''
      const csv = artifactUrl(data.pred_csv_url, endpoint) ?? ''
      return { status: 'success', field_image_url: field, pred_csv_url: csv, max_stress_mpa, max_stress_coord: coord,
        node_count, task_id, elapsed_sec, summary: `最大应力 ${max_stress_mpa} MPa，坐标 ${coord}。节点数 ${node_count}，耗时 ${elapsed_sec}s。` + (csv ? ` [CSV 数据](${csv})` : '') }
    } })
  } }
  ctx.multiuserHost.simulation.apply({ tools, systemPrompt: { section() {} } }, config)
  ctx.systemPrompt.section({ name: 'shared-stress', order: 112, text: '使用 simulate_stress 执行轮毂应力预测。先确认零件类型和六个载荷分量，力的单位为 N，力矩的单位为 N·mm。根据返回结果报告最大应力、坐标和可用产物。' })
}
