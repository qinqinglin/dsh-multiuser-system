import { createServer } from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const harness = resolve(process.argv[2])
const plugin = resolve(import.meta.dirname, '..')
const entry = ['--import', pathToFileURL(join(harness, 'node_modules/tsx/dist/esm/index.mjs')).href, join(harness, 'apps/cli/src/workspace-bin.ts')]
const fixture = await mkdtemp(join(tmpdir(), 'dsh-multiuser-smoke-'))
let inferenceCalls = 0
function modelReply(res) {
  inferenceCalls++
  const frames = [
    { type: 'message_start', message: { id: 'msg_local', model: 'deepseek-v4-flash', usage: { input_tokens: 3, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Tenant model fixture reply' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
    { type: 'message_stop' },
  ]
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end(frames.map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join(''))
}
const users = new Map([['13800000001', randomUUID()]])
const fixturePassword = 'p!'
const authService = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  if (req.url.endsWith('/messages')) return modelReply(res)
  const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  const operation = req.url.slice('/api/v1/internal/users/'.length)
  if (!req.url.startsWith('/api/v1/internal/users/') || !['login', 'phone-login', 'register'].includes(operation)) {
    return send(404, {})
  }
  const { phone, password } = JSON.parse(raw)
  if (operation !== 'phone-login' && password !== fixturePassword) return send(401, {})
  if (operation === 'register') {
    if (users.has(phone)) return send(409, {})
    users.set(phone, randomUUID())
  }
  const id = users.get(phone)
  if (!id) return send(401, {})
  return send(operation === 'register' ? 201 : 200, {
    authenticated: true, registered: operation === 'register', user: { id, phone, status: 'active' },
  })
})
authService.listen(0, '127.0.0.1')
await once(authService, 'listening')
let child
try {
  const portProbe = createServer()
  portProbe.listen(0, '127.0.0.1')
  await once(portProbe, 'listening')
  const port = portProbe.address().port
  await new Promise(resolve => portProbe.close(resolve))
  const origin = 'http://127.0.0.1:' + port
  const patch = join(fixture, 'multiuser.patch.yml')
  const home = join(fixture, 'host')
  await mkdir(home)
  await writeFile(patch, [
    '- id: webserver',
    '  config:',
    '    host: "127.0.0.1"',
    '    port: ' + port,
    '    requireDispatch: true',
    '- id: web-runtime',
    '  config: {openBrowser: false, printUrl: false}',
    '- insert:',
    '    - id: multiuser-system',
    '      name: ' + JSON.stringify(pathToFileURL(join(plugin, 'src/index.mjs')).href),
    "      config: !!js JSON.parse(process.env.DSH_MULTIUSER_CONFIG)",
  ].join('\n'))
  const a2aToken = 'local-smoke-a2a-service-credential'
  const a2aPatch = join(fixture, 'a2a.patch.yml')
  await writeFile(a2aPatch, JSON.stringify([{
    insert: [{
      id: 'fixture-a2a',
      name: '@deepseek-ai/dsh-a2a-server',
      config: {
        path: '/a2a', publicUrl: origin + '/a2a', cwd: 'MULTIUSER_TEST_CWD', preset: 'standard',
        agentPresets: { default: 'standard' }, turnTimeoutMs: 5000,
        identityBaseUrl: 'http://127.0.0.1:' + authService.address().port,
        identityClientId: 'fixture', identityServiceKey: 'local-auth-fixture-password-for-test',
        identityTimeoutMs: 4000, businessClientKeys: { fixture: a2aToken },
        agentCard: {
          name: 'Test', description: 'Local smoke test', version: '0.0.0',
          skills: [{ id: 'chat', name: 'Chat', description: 'Chat', tags: ['chat'] }],
        },
      },
    }],
  }]).replace('"MULTIUSER_TEST_CWD"','!!js process.cwd()'))
  const config = {
    stateRoot: join(fixture, 'state'), workspaceRoot: join(fixture, 'workspaces'),
    publicOrigin: origin, authOrigin: 'http://127.0.0.1:' + authService.address().port,
    authClient: 'fixture', authSecret: 'local-auth-fixture-password-for-test',
    allowUnconfined: true, a2aClients: { fixture: a2aToken },
    worker: {
      command: process.execPath, env: {
        TSX_TSCONFIG_PATH: join(harness, 'tsconfig.json'),
        DEEPSEEK_API_KEY: 'local-test-model-key',
        DEEPSEEK_BASE_URL: 'http://127.0.0.1:' + authService.address().port + '/anthropic',
      },
      args: [
        '--import', pathToFileURL(join(harness, 'node_modules/tsx/dist/esm/index.mjs')).href,
        join(harness, 'apps/cli/src/workspace-bin.ts'), '--profile', 'web', '--patch', a2aPatch, '--patch', join(plugin, 'deploy/worker.patch.yml'), '--no-open',
      ],
    },
  }
  const env = { ...process.env, DSH_HOME: home, TSX_TSCONFIG_PATH: join(harness, 'tsconfig.json'), DSH_MULTIUSER_CONFIG: JSON.stringify(config) }
  const archive = process.argv[3]
  const front = ['--patch', join(plugin, 'deploy/web-picker.patch.yml')]
  let args = ['--profile', 'web', '--patch', patch, ...front, '--no-open']
  if (archive) {
    const run = argv => {
      const result = spawnSync(process.execPath, [...entry, ...argv], { env, cwd: fixture, encoding: 'utf8' })
      assert.equal(result.status, 0, result.stdout + result.stderr)
    }
    run(['--profile', 'multiuser-smoke', '--from-default-profile', 'web', '--dump-config'])
    run(['plugin', '--profile', 'multiuser-smoke', 'add', resolve(archive)])
    args = ['--profile', 'multiuser-smoke', ...front, '--port', String(port), '--no-open']
  }
  child = spawn(process.execPath, [...entry, ...args], {
    cwd: fixture, env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  child.stdout.on('data', chunk => { log += chunk })
  child.stderr.on('data', chunk => { log += chunk })
  let html
  let lastProbe = 'no response'
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      const response = await fetch(origin + '/', { signal: AbortSignal.timeout(1000) })
      lastProbe = 'HTTP ' + response.status
      if (response.ok) { html = await response.text(); break }
      await response.body?.cancel()
    } catch (error) {
      lastProbe = error.cause?.code ?? error.message
    }
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  assert.ok(html?.includes('multiuser-system'),
    'Missing browser plugin at ' + origin + ' (' + lastProbe + ', exit ' + child.exitCode + '): ' + log.slice(-3500))
  const csrfResponse = await fetch(origin + '/__gw/csrf')
  const csrf = (await csrfResponse.json()).token
  const login = await fetch(origin + '/__gw/login', {
    method: 'POST', headers: {
      'content-type': 'application/json', origin, cookie: csrfResponse.headers.getSetCookie()[0].split(';')[0],
    },
    body: JSON.stringify({ csrf, username: '13800000001', password: fixturePassword }),
  })
  assert.equal(login.status, 200)
  const cookie = login.headers.getSetCookie()[0].split(';')[0]
  assert.equal((await fetch(origin + '/__gw/status', { headers: { cookie } })).status, 200)
  const worker = await fetch(origin + '/api/fixture-does-not-exist', { headers: { cookie } })
  assert.equal(worker.status, 404, (await worker.text()) + '\n' + log.slice(-3500))
  const initializeWorkspace = await fetch(origin + '/api/workspace/initializeDefault', {
    method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method: 'workspace/initializeDefault', payload: { args: {} } }),
  })
  assert.equal(initializeWorkspace.status, 200)
  const initialized = await initializeWorkspace.json()
  const workspace = join(config.workspaceRoot, '13800000001', 'workspace')
  assert.equal(initialized.result?.value?.workspace.path, workspace)
  assert.equal(initialized.result?.value?.workspace.title, 'workspace')
  const rpc = async (method, args) => {
    const response = await fetch(origin + '/api/' + method, {
      method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload: { args } }),
    })
    return (await response.json()).result
  }
  const listing = await rpc('directoryPicker/list', { path: workspace })
  assert.equal(listing?.ok, true, JSON.stringify(listing))
  assert.deepEqual(listing.value.crumbs.map(crumb => crumb.path), [workspace])
  const outside = await rpc('workspace/create', { request: { path: config.workspaceRoot } })
  assert.equal(outside?.error?.code, 'workspace/invalid-path', JSON.stringify(outside))
  const a2a = await fetch(origin + '/a2a/conversations?user_phone=13800000001', {
    headers: { 'x-a2a-client-id': 'fixture', authorization: 'Bearer ' + a2aToken },
  })
  assert.equal(a2a.status, 200, await a2a.text())
  if (process.env.DSH_MULTIUSER_TEST_TURN) {
    const turn = await fetch(origin + '/a2a/chat/stream', {
      method: 'POST', headers: {
        'x-a2a-client-id': 'fixture', authorization: 'Bearer ' + a2aToken, 'content-type': 'application/json',
      },
      body: JSON.stringify({ user_phone: '13800000001', content: 'Respond with a short line.' }),
      signal: AbortSignal.timeout(12000),
    })
    const events = await turn.text()
    assert.equal(turn.status, 200, events)
    assert.ok(events.includes('Tenant model fixture reply'), events)
    assert.ok(inferenceCalls > 0)
    console.log('The real A2A service streamed a turn from the configured local model endpoint.')
  }
  if (process.env.DSH_MULTIUSER_PLAYWRIGHT) {
    const { chromium } = await import(pathToFileURL(process.env.DSH_MULTIUSER_PLAYWRIGHT).href)
    const browser = await chromium.launch({ executablePath: process.env.DSH_MULTIUSER_CHROMIUM, headless: true })
    try {
      const screenshots = process.env.DSH_MULTIUSER_SCREENSHOTS
      if (screenshots) await mkdir(screenshots, { recursive: true })
      const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1360, height: 850 } })
      await page.goto(origin)
      const form = page.locator('[data-login-gate]')
      const account = form.getByRole('textbox', { name: 'Phone number or username' })
      await account.waitFor()
      if (screenshots) await form.screenshot({ path: join(screenshots, 'sign-in.jpg'), quality: 90, animations: 'disabled' })
      await form.getByRole('button', { name: 'Register', exact: true }).click()
      await account.fill('9-admin_1')
      await form.getByLabel('Password', { exact: true }).fill(fixturePassword)
      await form.getByLabel('Confirm password', { exact: true }).fill(fixturePassword)
      const registerResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/__gw/register')
      await form.locator('button[type=submit]').click()
      assert.equal((await registerResponse).status(), 201)
      await form.waitFor({ state: 'detached' })
      await page.context().clearCookies()
      await page.goto(origin)
      await account.fill('9-admin_1')
      await form.getByLabel('Password', { exact: true }).fill(fixturePassword)
      const loginResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/__gw/login')
      await form.locator('button[type=submit]').click()
      assert.equal((await loginResponse).status(), 200)
      await form.waitFor({ state: 'detached' })
      const status = await page.request.get(origin + '/__gw/status')
      assert.equal(status.status(), 200)
      assert.equal((await status.json()).user, '9-admin_1')
      await page.getByRole('button', { name: 'Add workspace', exact: true }).first().click()
      const picker = page.getByRole('dialog', { name: 'Select Workspace Directory' })
      await picker.getByRole('button', { name: 'New folder', exact: true }).click()
      await page.getByRole('textbox', { name: 'Folder name' }).fill('browser-project')
      await page.getByRole('textbox', { name: 'Folder name' }).press('Enter')
      await picker.getByRole('listitem').getByRole('button', { name: 'browser-project', exact: true }).waitFor()
      if (screenshots) await picker.screenshot({ path: join(screenshots, 'workspace-picker.jpg'), quality: 90, animations: 'disabled' })
      const added = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspace/create')
      await picker.getByRole('button', { name: 'Open', exact: true }).click()
      const registration = (await (await added).json()).result
      assert.equal(registration?.value?.workspace.path, join(config.workspaceRoot, '9-admin_1', 'workspace', 'browser-project'))
      await picker.waitFor({ state: 'detached' })
      console.log('Chromium registered and signed in as 9-admin_1, then added a project in its private workspace.')
    } finally { await browser.close() }
  }
  console.log('Harness source profile served the merged browser plugin and admitted a private dsh worker over IPC.')
} finally {
  if (child && child.exitCode === null) {
    const closed = once(child, 'close')
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      child.kill()
    }
    await closed
  }
  authService.closeAllConnections()
  await new Promise(resolve => authService.close(resolve))
  await rm(fixture, { recursive: true, force: true })
}
