/** Mount one tenant's Web and A2A services in the current process. */

import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { isPhone, workspaceDirectoryName } from './account.mjs'
import { acceptedJson } from './embed.mjs'
import { loadHost } from './host-compat.mjs'
import { openCaeBackends } from './cae-backends.mjs'
import { scopedPath } from './shared-terminal.mjs'
import { sharedModelKey, tenantSettings } from './shared-settings.mjs'
import { sharedPresets } from './shared-presets.mjs'
import { drawingCredentialsAvailable, drawingEndpoint, drawingResource } from './tenant-drawing.mjs'
import { tenantRoutes } from './tenant-routes.mjs'
import { cadDownload, cadPreviewAllowed, openCadProjects, openProjectIds, resolveCadBackend } from './tenant-cad.mjs'

const base = new Set([
  'llm', 'deepseek-llm-api-extensions', 'session', 'session-log-deepseek', 'typert', 'typert-loader', 'typert-gateway',
  'remote-access', 'agent', 'agent-default-model', 'credentials', 'session-persistence-jsonl',
  'attachment-local', 'session-query-sqlite', 'session-projection', 'storage',
  'storage-json', 'storage-domain', 'session-projection-cache', 'commands',
  'agent-loop', 'system-prompt', 'tools', 'working-directory', 'sandbox-policy',
  'session-title', 'session-title-llm', 'llm-pi-ai', 'llm-deepseek', 'timer', 'approval', 'permission', 'token-meter', 'llm-retry',
  'goal', 'goal-round-driver', 'user-questions', 'fs-observation-policy', 'jobs', 'skill', 'skill-postgres', 'skill-creator',
  'subagent', 'subagent-spawn-in-process', 'subagent-fork-in-process', 'timeout-policy',
  'spill-local', 'spill-policy', 'session-checkpoint-policy', 'tool-working-directory',
  'web', 'web-search-deepseek', 'web-deepseek-api', 'web-fetch-http',
])
const linuxBashBase = new Set([...base, 'subprocess', 'bash-sandbox', 'shell-env'])
const web = new Set(['workspace', 'workspace-controller', 'session-controller', 'connection', 'file-upload',
  'agent-preset-registry', 'terminal-controller', 'api-remotes', 'plugin-inventory', 'settings-controller', 'dsh-ears',
  'session-stats', 'session-turn-outline', 'workspace-files', 'session-reference', 'file-reference-local',
  'schedule', 'job-controller', 'subagent-model-selection-settings', 'cordis-host-runner'])
const streams = new Set(['$events', 'workspace/follow', 'session/follow', 'session/control', 'terminal/attach', 'terminal/retain',
  'workspaceFiles/watch', 'userQuestions/attachWait', 'job/list', 'job/follow'])
const businessPosts = new Set(['/a2a/chat/start', '/a2a/chat/stream', '/a2a/chat/respond', '/a2a/skills/create'])
const drawingPrefix = '/mechanical/api/v1/engineering-drawings'
const sessionCreate = '/api/session/create'
const modelDiscovery = '/api/llm/discoverModels'
const sharedModelCalls = new Set([modelDiscovery, '/api/credentials/set', '/api/credentials/unset'])
const cordisRunnerPrefix = '/api/dynamicCordisRunner/'
const cordisInventory = cordisRunnerPrefix + 'inventory'
const tenantCordisCalls = new Set([cordisInventory, cordisRunnerPrefix + 'syncInspectManifest'])
const getRpcPaths = new Set([
  '/api/session/list', '/api/session/search', '/api/session/page', '/api/session/modelCatalog',
  '/api/workspaceFiles/list', '/api/workspaceFiles/read', '/api/workspaceFiles/readBytes', '/api/workspaceFiles/stat',
  cordisInventory,
])
const privateResponseHeaders = { 'cache-control': 'private, no-store' }
const voiceSettings = '/api/dshEars/getSettings'
const voiceTranscribe = '/api/dshEars/transcribe'
const managedVoiceCalls = new Set([voiceTranscribe, '/api/dshEars/polish', '/api/dshEars/listReasoningEfforts'])
const rpcBodyLimit = 1024 * 1024
// dsh-ears accepts 24 MiB of audio, plus base64 expansion and the RPC envelope.
const voiceBodyLimit = 32 * 1024 * 1024 + 64 * 1024

async function managedVoiceView(response) {
  if (!response.ok) return response
  const body = await response.json()
  if (body.result?.ok === true) body.result.value.writable = false
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return Response.json(body, { headers, status: response.status })
}

/**
 * Proxy an authorized drawing or CAD resource without forwarding browser credentials.
 * @param {import('node:http').IncomingMessage} req - Browser request.
 * @param {import('node:http').ServerResponse} res - Browser response.
 * @param {string} target - Operator-selected backend resource URL.
 * @param {{apiKey?: string, filename?: string, viewer?: boolean}} options - Backend authentication and response mode.
 * @returns Resolves when the response stream finishes.
 */
export async function sendEngineeringFile(req, res, target, options = {}) {
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, { allow: 'GET, HEAD' }).end()
  const close = new AbortController()
  const onClose = () => close.abort()
  res.once('close', onClose)
  try {
    const headers = {
      ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
      ...(options.viewer ? { accept: req.headers.accept ?? '*/*' } : {}),
    }
    const upstream = await fetch(target, { method: req.method, headers, redirect: 'error',
      signal: AbortSignal.any([close.signal, AbortSignal.timeout(45000)]) })
    if (!upstream.ok) {
      await upstream.body?.cancel()
      return res.writeHead(upstream.status === 401 || upstream.status === 403 ? 404 : upstream.status).end()
    }
    const contentType = upstream.headers.get('content-type')
    const type = contentType?.split(';', 1)[0]
    const inline = !options.filename && (['image/png', 'image/jpeg', 'image/svg+xml', 'application/pdf'].includes(type)
      || (options.viewer && ['text/html', 'application/json'].includes(type)))
    res.writeHead(200, {
      'content-type': inline ? contentType : 'application/octet-stream', 'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': options.viewer && inline
        ? upstream.headers.get('content-security-policy') ?? 'sandbox' : 'sandbox',
      ...(inline ? {} : { 'content-disposition': `attachment; filename="${options.filename ?? 'artifact'}"` }),
    })
    if (!upstream.body) return res.end()
    await pipeline(upstream.body, res)
  } finally {
    res.off('close', onClose)
  }
}

function selectedRows(host, bundle, ids, showInactive = false) {
  const file = join(host.root, 'packages/bundle', bundle, 'cordis.patch.yml')
  const rows = host.boot.loadOverlayPatches('shared tenant', file).flatMap(patch => patch.insert ?? [])
  const active = rows.filter(row => ids.has(row.id))
  if (active.length !== ids.size) throw new Error('shared tenant: expected bundle rows are missing')
  return showInactive ? rows.map(row => ids.has(row.id) ? row : { ...row, disabled: true }) : active
}

function localDirectory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  if (!lstatSync(path).isDirectory() || realpathSync(path) !== path) {
    throw new Error('shared tenant: tenant data path must be a real directory')
  }
  return path
}

/** Read the deployment's business service group for every shared tenant. */
export function deploymentServiceRows(runtime) {
  const path = join(runtime.root, 'deployments/bell/services.patch.yml')
  const rows = runtime.boot.loadOverlayPatches('shared tenant services', path).flatMap(patch => patch.insert ?? [])
  const [group, duplicate] = rows.filter(row => row.id === 'tenant-services')
  if (duplicate || group?.name !== 'cordis:group' || group.group !== true || !Array.isArray(group.config)) {
    throw new Error('shared tenant: deployments/bell/services.patch.yml must declare one tenant-services group')
  }
  function resolveRow(row) {
    if (row.group && Array.isArray(row.config)) return { ...row, config: row.config.map(resolveRow) }
    if (row.name.startsWith('cordis:') || row.name.startsWith('file:')) return row
    try {
      runtime.boot.resolvePluginResource(row.name, runtime.webBase)
      return row
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
    }
    return { ...row, name: pathToFileURL(runtime.boot.resolvePluginResource(row.name, runtime.pluginBase)).href }
  }
  return group.config.map(resolveRow)
}

function tenantVision() {
  const model = process.env.BELLAI_LOCAL_VISION_MODEL_ID?.trim()
  if (!model) return undefined
  const baseUrl = process.env.BELLAI_LOCAL_MODEL_BASE_URL?.trim()
  const endpoint = URL.parse(baseUrl ?? '')
  if (!endpoint || !['https:', 'http:'].includes(endpoint.protocol) ||
    endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !process.env[sharedModelKey]?.trim()) {
    throw new Error('shared tenant: BELLAI_LOCAL_VISION_MODEL_ID requires BELLAI_LOCAL_MODEL_BASE_URL and BELLAI_LOCAL_MODEL_API_KEY')
  }
  return { model, baseUrl, apiKeyEnv: sharedModelKey }
}

/** Provide a private tenant factory for the multi-user dispatch plugin. */
export async function createTenantProvider(ctx, config) {
  const { host, tls } = ctx.get('webStartup') ?? {}
  if (tls !== undefined || !['127.0.0.1', '::1', 'localhost'].includes(host ?? '127.0.0.1')) {
    throw new Error('shared tenant: bind the Web listener to loopback HTTP and terminate HTTPS at the local proxy')
  }
  const runtime = await loadHost(ctx)
  const services = deploymentServiceRows(runtime)
  const vision = tenantVision()
  const backends = config.caeBackendsFile === undefined ? undefined : openCaeBackends(config.caeBackendsFile)
  return {
    currentCaeBackend: backends && (tenant => backends().get(tenant.phone)),
    async open(tenant, backend) {
      try {
        const cadBackend = backends ? backend : resolveCadBackend(config.caeBackends, tenant.phone)
        return await openTenant(tenant, config, runtime, services, vision, cadBackend)
      }
      catch (error) {
        console.error('shared tenant: startup failed:', error)
        throw error
      }
    },
  }
}

async function openTenant(account, config, runtime, services, vision, cadBackend) {
  const { boot, reconcileProfilePatches, PluginPackages } = runtime.boot
  const { RemoteStreamMuxServer } = runtime.gateway
  const { RemoteError } = runtime.errors
  const { bridge } = runtime.bridge
  const { home, workspace } = account
  if (realpathSync(home) !== home || realpathSync(workspace) !== workspace) {
    throw new Error('shared tenant: tenant paths changed after admission')
  }
  const accountLayout = config.workspaceLayout === 'account'
  if (accountLayout && (home !== join(realpathSync(config.workspaceRoot), workspaceDirectoryName(account.phone))
    || workspace !== join(home, 'workspace'))) {
    throw new Error('shared tenant: account home and workspace do not match the configured accounts root')
  }
  const readRoot = accountLayout ? home : workspace
  const bashRoot = accountLayout ? home : workspace
  const sharedKey = process.env[sharedModelKey]?.trim()
  const sharedModel = process.env.BELLAI_LOCAL_MODEL_ID?.trim() || 'deepseek-v4-flash'
  const provider = sharedKey ? {
    bellai: {
      displayName: 'bellai', api: 'openai-completions', baseURL: process.env.BELLAI_LOCAL_MODEL_BASE_URL,
      apiKeyEnv: sharedModelKey, models: [{ id: sharedModel }],
    },
  } : {}
  const defaults = {
    'llm-pi-ai': { providers: provider },
    'agent-default-model': { provider: sharedKey
      ? process.env.BELLAI_LOCAL_MODEL_PROVIDER?.trim() || (vision ? 'modlens-bellai' : 'bellai')
      : 'deepseek-official', model: sharedModel },
    'agent-preset-registry': { default: 'standard' },
    ...config.sharedVoice === undefined ? {} : {
      'dsh-ears': {
        general: { displayName: 'voice' },
        recognition: { backend: 'cloud-openai', cloudProvider: 'custom' },
        cloudAsr: { customOpenAi: config.sharedVoice },
      },
    },
    permission: {
      defaultPreset: 'workspace-write',
      presets: {
        'read-only': { sandbox: 'read-only', approval: 'ask',
          description: accountLayout ? 'Read files inside your account directory.' : 'Read files inside this workspace.' },
        'workspace-write': { sandbox: 'workspace-write', approval: 'ask',
          description: accountLayout ? 'Read files inside your account directory and modify files inside this workspace.'
            : 'Read and modify files inside this workspace.' },
      },
    },
  }
  const documentEnabled = Boolean(sharedKey && provider.bellai?.baseURL && process.env.BELLAI_LOCAL_VISION_MODEL_ID?.trim() === 'qwen3.6')
  const drawingEnabled = drawingCredentialsAvailable(process.env)
  const drawingTarget = drawingEnabled ? drawingEndpoint(process.env) : undefined
  const artifacts = Object.fromEntries(['material-analysis', 'topology-opt'].map(name => [name, localDirectory(join(home, name))]))
  const routes = tenantRoutes()
  const dynamicsEndpoint = process.env.DYNAMICS_SERVICE_URL?.trim() || process.env.BELLAI_CLIENT_TARGET_URL?.trim() || config.bellOrigin.origin
  const linuxBash = process.platform === 'linux'
  const presets = sharedPresets(runtime, {
    documentEnabled, drawingEnabled, linuxBash, workspace, artifacts,
    simulationEndpoint: process.env.DSH_MULTIUSER_SIMULATION_URL?.trim() || undefined,
    dynamicsEndpoint,
  })
  const unavailable = new Map(presets.flatMap(entry => entry.unavailable === undefined ? [] : [[entry.row.config.id, entry.unavailable]]))
  const documentRows = documentEnabled ? [{
    id: 'tenant-document-runtime', name: 'cordis:group', group: true,
    isolate: { llm: true, subprocess: true },
    config: [{
      id: 'document-llm', name: '@deepseek-ai/dsh-llm',
    }, {
      id: 'document-adapter', name: '@deepseek-ai/dsh-llm-pi-ai',
      config: { providers: { 'document-fixed': {
        api: 'openai-completions', baseURL: provider.bellai.baseURL, apiKeyEnv: sharedModelKey,
        models: [{ id: 'qwen3.6', input: ['text', 'image'] }],
      } } },
    }, {
      id: 'office-converter', name: '@deepseek-ai/dsh-subprocess-local',
    }, {
      id: 'document-recognition', name: '@deepseek-ai/dsh-document-recognition',
      config: { dshHome: home, provider: 'document-fixed', model: 'qwen3.6', maxDocumentBytes: 50 * 1024 * 1024, timeoutMs: 120_000, batchSize: 3 },
    }],
  }] : []
  const baseRows = selectedRows(runtime, 'base', linuxBash ? linuxBashBase : base, true).map(row => {
    if (linuxBash && row.id === 'bash-sandbox') {
      return { ...row, name: new URL('./tenant-bash.mjs', import.meta.url).href, config: { ...row.config, workspace, bashRoot } }
    }
    if (row.id === 'typert-gateway') {
      return { ...row, name: new URL('./tenant-gateway.mjs', import.meta.url).href, inject: ['multiuserHost', 'tenantHome'] }
    }
    if (row.id === 'ptc-runtime') {
      return { id: row.id, name: new URL('./tenant-ptc.mjs', import.meta.url).href,
        config: { cwd: workspace, defaultTimeoutMs: 30000, maxTimeoutMs: 120000, maxConcurrentRuns: 12,
          maxProgramBytes: 256 * 1024, maxOutputBytes: 128 * 1024, memoryBytes: 24 * 1024 * 1024 } }
    }
    if (row.id === 'skill-postgres' || row.id === 'skill-creator') {
      return { ...row, name: pathToFileURL(join(runtime.root, 'packages/skill', row.id, 'src/index.ts')).href }
    }
    return row
  })
  const dir = localDirectory(resolve(config.stateRoot, 'tenant-profiles', account.id))
  const patches = [
    { insert: [...baseRows, ...selectedRows(runtime, 'web-app', web), ...services,
      ...presets.map(entry => entry.row), ...documentRows, {
      id: 'directory-picker-browse', name: '@deepseek-ai/dsh-host-directory-picker-browse',
      config: { rootDirectory: workspace },
    }, {
      id: 'fs-local',
      name: new URL('./shared-fs.mjs', import.meta.url).href,
      inject: ['multiuserHost'],
      config: { cwd: workspace, readRoot },
    }, {
      id: 'workspace-terminal', name: new URL('./shared-terminal.mjs', import.meta.url).href,
      inject: ['multiuserHost'],
      config: { root: workspace },
    }, {
      id: 'tenant-settings', name: new URL('./shared-settings.mjs', import.meta.url).href,
      inject: ['profileContext', 'tenantSettings', 'multiuserHost'],
    }] },
    ...Object.entries(defaults).map(([id, config]) => ({ id, config })),
    { id: 'approval', config: { policy: 'ask' } },
    { id: 'credentials', config: { dshHome: home } },
    { id: 'session-persistence-jsonl', config: { root: localDirectory(join(home, 'sessions')) } },
    { id: 'attachment-local', config: { dshHome: home } },
    { id: 'storage-json', config: { root: localDirectory(join(home, 'storages')) } },
    { id: 'spill-local', config: { root: localDirectory(join(home, 'spill')) } },
    { id: 'workspace-controller', config: { workspaceRoot: workspace } },
    { id: 'session-controller', config: { nativeOpen: false } },
    { id: 'working-directory', config: { defaultDirectory: workspace } },
    { id: 'sandbox-policy', config: { workspaceRoot: workspace, mode: 'workspace-write' } },
    { id: 'terminal-controller', config: { shellCandidates: [], unattendedTimeoutMs: 0 } },
    { id: 'connection', inject: [], config: {} },
  ]
  const rootConfig = fileURLToPath(new URL('./tenant.cordis.yml', import.meta.url))
  const cadProjects = await openCadProjects(dir, runtime.writer.writeFileAtomic, cadBackend)
  const drawingProjects = await openProjectIds(dir, 'drawing', runtime.writer.writeFileAtomic)
  const settings = await tenantSettings(dir, patches, defaults, {
    reconcileProfilePatches, writeFileAtomic: runtime.writer.writeFileAtomic, managedModels: config.proxiedHttps,
  })
  const tenant = await boot('shared tenant', rootConfig, settings.compose(), async ctx => {
    ctx.provide('multiuserHost', runtime)
    ctx.provide('webServer', { register: routes.register })
    ctx.provide('tenantDynamicsModels', new Map())
    ctx.provide('tenantCadProjects', cadProjects)
    ctx.provide('tenantDrawingProjects', drawingProjects)
    class TenantPluginPackages extends PluginPackages {
      packageOf(specifier, base) {
        return super.packageOf(specifier, base) ?? super.packageOf(specifier, runtime.webBase) ?? super.packageOf(specifier, runtime.pluginBase)
      }
      metaOf(specifier, base) {
        return super.metaOf(specifier, base) ?? super.metaOf(specifier, runtime.webBase) ?? super.metaOf(specifier, runtime.pluginBase)
      }
    }
    await ctx.plugin(TenantPluginPackages)
    ctx.provide('tenantHome', home)
    ctx.provide('tenantDeployment', {
      accountId: isPhone(account.phone) ? account.bell_id : undefined,
      artifacts, caeBackend: cadBackend, vision,
      dynamics: { endpoint: dynamicsEndpoint, timeoutMs: 120000, maxModels: 32 },
      robotArchive: join(home, 'robot-motion', 'v1'),
      usageOutboxPath: join(dir, 'usage-outbox'),
    })
    if (!linuxBash) {
      const unavailableShell = () => { throw new Error('Host command execution is unavailable in the shared Web tenant') }
      ctx.provide('shell', { sandboxMode: 'workspace-write', resolve: unavailableShell, execute: unavailableShell })
    }
    ctx.on('agent-preset/roster', async (_rows, next) => (await next()).map(row =>
      unavailable.has(row.id) ? { ...row, broken: unavailable.get(row.id) } : row))
    ctx.on('agent-preset/authorize', (id, _operation, next) => {
      const reason = unavailable.get(id)
      if (reason) throw new RemoteError('agent-preset/invalid', reason, { agentPreset: id, reason })
      return next()
    })
    const inherited = Object.fromEntries([sharedModelKey, 'DEEPSEEK_API_KEY', 'DEEPSEEK_WEB_SEARCH_BASE_URL']
      .filter(key => process.env[key]?.trim()).map(key => [key, process.env[key].trim()]))
    ctx.provide('launchEnvironment', runtime.env.createLaunchEnvironmentSnapshot([
      { source: 'process', values: inherited },
    ]))
    ctx.provide('tenantSettings', settings)
    ctx.provide('profileContext', {
      name: 'web', dir, home: dir, cwd: workspace, patchPath: join(dir, 'cordis.patch.yml'),
      installAnchor: runtime.anchor,
      startedBundles: [], overlays: [], telemetryDisabledEnv: '1',
    })
  }, runtime.webBase)
  try {
    for (const service of ['connection', 'typertGateway', 'workspaceController', 'directoryPickerController',
      'sessionController', 'terminalController', 'agentPresets', 'workingDirectory', 'dynamicCordisRunner',
      'settings', 'settingsController', 'pluginInventory', 'dshEarsPolish', 'permissionPresets', 'fileUploads']) {
      if (tenant.get(service) === undefined) throw new Error(`shared tenant: required service ${service} is unavailable`)
    }
    await tenant.workspaceRegistry.initializeDefault(async () => workspace)
    const a2a = await openBusiness(tenant, account, config, runtime.a2a)
    const { connection, typertGateway } = tenant
    const handler = connection.createSharedFetchHandler('/api')
    const dispatchWeb = createTenantWebDispatch({
      config, routes, bridge, handler, peer: connection.browserPeer,
      workspace, registry: tenant.workspaceRegistry, sharedBaseURL: provider.bellai?.baseURL,
    })
    const mux = new RemoteStreamMuxServer(
      (endpoint, payload, uplink, peer, control) => {
        if (!streams.has(endpoint)) throw new RemoteError('gateway/not-found', 'Stream is unavailable', {})
        return typertGateway.wireStream.open(endpoint, payload, uplink, peer, control.signal)
      }, typertGateway.wireStream.failure, 25_000, 1024 * 1024,
    )
    return {
      async http(req, res, valid, { business, value, accept }) {
        if (res.destroyed) return
        if (business) {
          if (!valid()) return res.writeHead(401).end()
          const path = new URL(req.url, 'http://shared-tenant').pathname
          if (a2a === undefined || (req.method === 'POST' && !businessPosts.has(path))) {
            return res.writeHead(404, { 'content-type': 'application/json' })
              .end('{"error":{"code":"route_unavailable","message":"route_unavailable"}}')
          }
          if (value !== undefined) req.body = value
          const end = res.end
          if (accept) res.end = function (chunk, ...args) {
            if (this.statusCode === 202) {
              chunk = acceptedJson(chunk, accept)
              this.setHeader('content-length', String(chunk.length))
              this.removeHeader('etag')
            }
            return end.call(this, chunk, ...args)
          }
          const finished = Promise.withResolvers()
          const close = () => finished.resolve()
          res.once('close', close)
          res.once('finish', close)
          try {
            await a2a.route.handler(req, res)
            await finished.promise
          } finally {
            if (accept) res.end = end
            res.off('close', close)
            res.off('finish', close)
          }
          return
        }
        const url = new URL(req.url, 'http://shared-tenant')
        const path = url.pathname
        if (path.startsWith('/cae/')) {
          if (!valid()) return res.writeHead(401).end()
          if (req.url.split('?', 1)[0] !== path || !cadPreviewAllowed(cadProjects, url, req.method)) return res.writeHead(404).end()
          return dispatchWeb(req, res, path, valid)
        }
        const file = cadDownload(cadProjects, path)
        if (file !== undefined) {
          if (!valid()) return res.writeHead(401).end()
          if (file === null) return res.writeHead(404).end()
          return sendEngineeringFile(req, res, `${file.endpoint}/files/${file.id}/${file.file}`, { apiKey: file.apiKey, filename: file.file })
        }
        if (drawingTarget && path.startsWith(drawingPrefix + '/')) {
          if (!valid()) return res.writeHead(401).end()
          const drawing = drawingResource(drawingProjects, url, req.method)
          if (req.url.split('?', 1)[0] !== path || !drawing) return res.writeHead(404).end()
          return sendEngineeringFile(req, res, drawingTarget + path.slice('/mechanical'.length) + url.search,
            { viewer: drawing.kind !== 'artifact' })
        }
        return dispatchWeb(req, res, path, valid)
      },
      upgrade(req, socket, head) {
        mux.handleUpgrade(req, socket, head, connection.browserPeer)
      },
      async dispose() {
        try {
          await settings.close()
          await mux.close()
        }
        finally {
          try { await a2a?.dispose() }
          finally { await tenant.fiber.dispose() }
        }
      },
    }
  } catch (error) {
    await tenant.fiber.dispose()
    throw error
  }
}

/** Dispatch HTTP requests to the current tenant's registered routes and Connection. */
export function createTenantWebDispatch({ config, routes, bridge, handler, peer, workspace, registry, sharedBaseURL }) {
  const managedVoice = config.sharedVoice !== undefined
  return async (req, res, path, valid) => {
    if (!valid()) return res.writeHead(401).end()
    const tenantCordisCall = path.startsWith(cordisRunnerPrefix)
    if ((config.proxiedHttps && path === modelDiscovery) || (!managedVoice && managedVoiceCalls.has(path))
      || (tenantCordisCall && !tenantCordisCalls.has(path))) {
      return res.writeHead(404, { 'content-type': 'application/json' }).end('{"ok":false,"code":"route_unavailable"}')
    }
    if (path !== sessionCreate && !sharedModelCalls.has(path) && path !== voiceSettings && !managedVoiceCalls.has(path) && !tenantCordisCall) {
      const route = routes.match(path)
      if (route) return route(req, res)
    }
    if (!path.startsWith('/api/')) {
      return res.writeHead(404, { 'content-type': 'application/json' }).end('{"ok":false,"code":"route_unavailable"}')
    }
    await bridge(req, res, {
      requestBodyMode: handler.requestBodyMode,
      fetch: async (request, peer) => {
        if (!valid()) return new Response('unauthorized', { status: 401 })
        const getRpc = request.method === 'GET' && getRpcPaths.has(path)
        const rpcRequest = getRpc ? rpcRequestFromGet(request, path) : request
        if (rpcRequest instanceof Response) return rpcRequest
        const scoped = await scopeRequest(path, rpcRequest, workspace, registry, sharedBaseURL)
        if (!valid()) return new Response('unauthorized', { status: 401 })
        if (scoped instanceof Response) return scoped
        const response = await handler.fetch(scoped, peer)
        if (getRpc) {
          const headers = new Headers(response.headers)
          headers.set('cache-control', privateResponseHeaders['cache-control'])
          return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
        }
        return managedVoice && path === voiceSettings ? managedVoiceView(response) : response
      },
    }, peer, path === voiceTranscribe ? voiceBodyLimit : rpcBodyLimit)
  }
}

function rpcRequestFromGet(request, path) {
  const url = new URL(request.url)
  const input = url.searchParams.get('args')
  const invalid = () => Response.json({ ok: false, code: 'invalid_rpc_args' }, { status: 400, headers: privateResponseHeaders })
  let args = path === '/api/session/list' ? { _request: {} } : {}
  if (url.searchParams.size !== (input === null ? 0 : 1)) return invalid()
  if (input !== null) {
    try { args = JSON.parse(input) }
    catch { return invalid() }
    if (args === null || typeof args !== 'object' || Array.isArray(args)) return invalid()
  }
  url.search = ''
  const headers = new Headers(request.headers)
  headers.delete('content-length')
  headers.delete('transfer-encoding')
  headers.set('content-type', 'application/json')
  return new Request(url, {
    method: 'POST', headers, signal: request.signal,
    body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method: path.slice('/api/'.length), payload: { args } }),
  })
}

async function scopeRequest(path, request, workspace, registry, sharedBaseURL) {
  if (path === sessionCreate) return scopeSessionCreate(request, workspace, registry)
  if (!sharedModelCalls.has(path)) return request
  const body = await request.clone().json().catch(() => undefined)
  const args = body?.payload?.args
  if (args?.ref === sharedModelKey
    || (path === modelDiscovery && args?.request?.provider === 'bellai' && args.request.baseURL !== sharedBaseURL)) {
    return Response.json({ type: 'server-response', rpcId: body.rpcId, result: {
      ok: false, error: { code: 'gateway/bad-request', message: 'The shared model credential and endpoint are managed by the deployment', details: {} },
    } })
  }
  return request
}

async function scopeSessionCreate(request, workspace, registry) {
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return request
  const body = await request.clone().json().catch(() => undefined)
  const args = body?.payload?.args?.request
  if (body?.method !== 'session/create' || typeof args !== 'object' || args === null || Array.isArray(args)) return request
  const selected = args.workspaceId === undefined ? undefined : registry.get(args.workspaceId)
  if (args.workspaceId !== undefined && (selected === undefined || args.cwd !== undefined)) return request
  if (args.cwd !== undefined && typeof args.cwd !== 'string') return request
  let cwd
  try { cwd = await scopedPath(workspace, workspace, selected?.path ?? args.cwd ?? workspace) }
  catch {
    return Response.json({ type: 'server-response', rpcId: body.rpcId, result: {
      ok: false, error: { code: 'gateway/bad-request', message: 'Working directory is outside the tenant workspace or unavailable', details: {} },
    } })
  }
  if (selected !== undefined) return request
  args.cwd = cwd
  return new Request(request, { body: JSON.stringify(body) })
}

async function openBusiness(tenant, account, config, { Config: a2aSchema, mountA2ARoutes }) {
  if (config.a2aClients.size === 0) return undefined
  const preset = process.env.DSH_A2A_PRESET ?? 'standard'
  const configured = a2aSchema({
    path: '/a2a',
    publicUrl: new URL('/a2a', config.publicOrigin).href,
    cwd: account.workspace, preset,
    agentPresets: JSON.parse(process.env.A2A_AGENT_PRESETS ?? JSON.stringify({ default: preset })),
    turnTimeoutMs: Number(process.env.DSH_A2A_TURN_TIMEOUT_MS ?? 1800000),
    identityBaseUrl: config.bellOrigin.origin, identityClientId: config.bellClient,
    identityServiceKey: config.bellSecret, identityTimeoutMs: Number(process.env.BELLAI_DSH_IDENTITY_TIMEOUT_MS ?? 10000),
    businessClientKeys: Object.fromEntries(config.a2aClients),
    agentCard: { name: 'DSH Agent', description: 'Workspace chat', version: '0.1.0',
      skills: [{ id: 'general', name: 'General agent', description: 'Chat in the user workspace', tags: ['general'] }] },
  })
  const identity = { userId: account.bell_id, registered: false, phone: /^(?:1[3-9]\d{9}|external:[0-9a-f]{64})$/u.test(account.phone)
    ? account.phone : 'external:' + createHash('sha256').update(account.id).digest('hex') }
  let registered
  const fiber = tenant.plugin({ name: 'shared-a2a',
    inject: ['agents', 'agentDefaultModel', 'agentPresets', 'storageDomain', 'sessionPersistence', 'sessions'],
    apply: ctx => mountA2ARoutes(ctx, configured, route => {
      registered = route
      return () => { registered = undefined }
    }, identity, true),
  })
  await fiber.await()
  if (registered === undefined) throw new Error('shared tenant: A2A route is unavailable')
  return { route: registered, dispose: () => fiber.dispose() }
}
