/** Reuse the Web preset catalog and mount workspace-confined tool rows. */

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const presetModule = '@deepseek-ai/dsh-agent-preset'

function confinedRows(rows, options) {
  return rows.map(row => {
    if (row.group && Array.isArray(row.config)) return { ...row, config: confinedRows(row.config, options) }
    if (row.disabled === true) return row
    if (row.id === 'workflow-worker-thread' || row.id === 'workflow-ptc') {
      return { id: row.id, name: 'cordis:group', group: true, isolate: { ptcRuntime: true }, config: [
        { id: 'workflow-guest-runtime', name: new URL('./tenant-workflow.mjs', import.meta.url).href },
        { id: 'native-workflow-engine', name: row.name,
          config: { ...row.config, maxConcurrentAgents: 4, maxTotalAgents: 24, maxItemsPerCall: 128 } },
      ] }
    }
    if (row.id === 'agent-configuration-review') {
      return { ...row, name: pathToFileURL(join(options.hostRoot, 'packages/host/bell-client-web-proxy/src/agent-configuration-review.ts')).href }
    }
    if (row.id === 'tool-cad' || row.id === 'tool-cae') {
      return { ...row, name: new URL('./tenant-cad.mjs', import.meta.url).href,
        config: { ...row.config, tool: row.id === 'tool-cad' ? 'cad' : 'cae' } }
    }
    if (['tool-bash', 'tool-pwsh', 'persistent-bash', 'persistent-pwsh'].includes(row.id)) {
      if (row.id === 'tool-bash' && options.linuxBash) return row
      return { ...row, name: new URL('./tenant-command.mjs', import.meta.url).href,
        config: { name: row.id.endsWith('pwsh') ? 'pwsh' : 'bash', root: options.workspace } }
    }
    if (row.id === 'fs-local') {
      return { ...row, name: new URL('./shared-fs.mjs', import.meta.url).href,
        inject: ['multiuserHost'], config: { cwd: options.workspace } }
    }
    if (row.id === 'tool-simulation') {
      return { ...row, name: new URL('./tenant-simulation.mjs', import.meta.url).href,
        config: { ...row.config, endpoint: options.simulationEndpoint ?? row.config.endpoint } }
    }
    if (row.id === 'tool-dynamics') {
      return { ...row, name: new URL('./tenant-dynamics.mjs', import.meta.url).href,
        config: { endpoint: options.dynamicsEndpoint, timeoutMs: 120000, maxModels: 32 } }
    }
    if (row.id === 'skill-filesystem') {
      return { ...row, name: new URL('./tenant-skills.mjs', import.meta.url).href,
        config: {
          customSkillDirs: [join(options.workspace, '.dsh/skills'), join(options.workspace, '.agents/skills')],
          bundledSkillDir: options.bundledSkillDir ?? row.config?.bundledSkillDir,
        } }
    }
    if (row.id === 'tool-fs-search') {
      return { ...row, name: new URL('./tenant-search.mjs', import.meta.url).href,
        config: { maxEntries: 2000, maxFiles: 160, maxResults: 60, timeoutMs: 15000 } }
    }
    if (row.id === 'agent-instructions') {
      return { ...row, name: new URL('./tenant-instructions.mjs', import.meta.url).href }
    }
    if (row.id === 'material-analysis' || row.id === 'topology-opt') {
      return { ...row, config: { ...row.config, artifactDir: options.artifacts[row.id] } }
    }
    if (row.id === 'engineering-drawing-artisan') return options.drawingEnabled
      ? { ...row, name: new URL('./tenant-drawing.mjs', import.meta.url).href } : { ...row, disabled: true }
    if (row.id === 'tool-document-extract' && !options.documentEnabled) return { ...row, disabled: true }
    return row
  })
}

/** Load platform-configured presets and substitute the tenant-specific runtime adapters. */
export function sharedPresets(host, options) {
  const { composeEntries, loadOverlayPatches } = host.boot
  const files = [
    ...['standard', 'ptc', 'minimal', 'cordis'].map(name => join(host.root, 'packages/bundle/web-app/presets', name + '.patch.yml')),
    join(host.root, 'deployments/bell/presets.patch.yml'),
  ]
  const layers = files.map(file => loadOverlayPatches('shared tenant presets', file))
  return composeEntries(layers).filter(row => row.name === presetModule).map(row => {
    const { id, name, order, plugins } = row.config
    // The creator's shipped skills are outside the tenant filesystem's read root.
    const bundledSkillDir = id === 'cordis' ? join(host.root, 'deployments/bell/presets/cordis/skills') : undefined
    const unavailable = id === 'document-recognition' && !options.documentEnabled
      ? 'Configure a shared model and vision model to use document recognition.'
      : id === 'engineering-drawing-artisan' && !options.drawingEnabled
        ? 'Configure BELLAI_DSH_SERVICE_KEY or BELLAI_SERVICE_KEYS to use the engineering drawing service.' : undefined
    return { unavailable, row: {
      id: row.id,
      name: new URL('./tenant-preset.mjs', import.meta.url).href,
      config: {
        id, name, order,
        description: row.config.description,
        plugins: confinedRows(plugins, { ...options, hostRoot: host.root, bundledSkillDir }),
      },
    } }
  })
}
