import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { apply } from '../src/index.mjs'
import { resolveConfig } from '../src/config.mjs'
import { createTenantProvider } from '../src/shared-tenant.mjs'
import { tenantSettings } from '../src/shared-settings.mjs'
import { apply as migrate } from '../src/migration.mjs'
import { TenantStore, legacySessionVersionColumn } from '../src/store.mjs'
import { tenantUserHeader } from '../src/runtime.mjs'

function service(handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  return once(server, 'listening').then(() => ({
    server, origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }),
  }))
}

test('public single-process Web requires local HTTPS forwarding while worker mode still requires an isolated launcher', async () => {
  const publicOrigin = 'https://harness.example.test:8443'
  const input = {
    runtimeMode: 'single-process', publicOrigin, allowUnconfined: true,
    stateRoot: tmpdir(), workspaceRoot: tmpdir(),
    authOrigin: 'https://accounts.example.test', authClient: 'test',
    authSecret: 'test-only-auth-service-credential',
  }
  const config = resolveConfig(input)
  assert.equal(config.proxiedHttps, true)
  assert.equal(config.worker.command, undefined)
  assert.equal(resolveConfig({ ...input, publicOrigin: 'http://127.0.0.1' }).proxiedHttps, false)
  assert.throws(() => resolveConfig({ ...input, publicOrigin: 'http://harness.example.test' }), /requires HTTPS/)
  assert.throws(() => resolveConfig({ ...input, runtimeMode: 'worker' }), /unconfined workers/)
  assert.throws(() => resolveConfig({ ...input, runtimeMode: 'worker', allowUnconfined: false,
    worker: { command: process.execPath } }), /production requires an absolute isolation launcher/)
  await assert.rejects(createTenantProvider({ get: () => ({ host: '192.0.2.1' }) }, config), /loopback HTTP/)
  await assert.rejects(createTenantProvider({ get: () => ({ host: '127.0.0.1', tls: {} }) }, config), /loopback HTTP/)
})

test('deployment-managed models leave saved tenant model settings available to local HTTP', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-model-settings-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'settings.json')
  const settings = JSON.stringify({
    'llm-pi-ai': { providers: { personal: { baseURL: 'https://model.example.test' } } },
    'agent-default-model': { provider: 'personal', model: 'personal-model' },
  })
  await writeFile(path, settings)
  const defaults = { 'llm-pi-ai': { providers: {} }, 'agent-default-model': { provider: 'bellai', model: 'shared-model' } }
  const proxied = await tenantSettings(directory, [], defaults, { managedModels: true })
  assert.deepEqual(proxied.compose(), [])
  assert.equal(proxied.read('llm-pi-ai'), undefined)
  await assert.rejects(proxied.write(undefined, 'llm-pi-ai', {}), /managed by the deployment/)
  assert.equal(await readFile(path, 'utf8'), settings)
  const local = await tenantSettings(directory, [], defaults, { managedModels: false })
  assert.equal(local.compose()[0].config.providers.personal.baseURL, 'https://model.example.test')
  assert.equal(local.compose()[1].config.provider, 'personal')
})

function mockAuth() {
  const people = new Map()
  const counts = new Map()
  const received = []
  const ready = service(async (req, res) => {
    const operation = req.url.split('/').at(-1)
    counts.set(operation, (counts.get(operation) ?? 0) + 1)
    let raw = ''
    for await (const chunk of req) raw += chunk
    const credentials = JSON.parse(raw)
    received.push(credentials)
    const phone = credentials.phone.trim()
    const { password } = credentials
    let user = people.get(phone)
    const send = (code, value) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (operation !== 'login' && operation !== 'register') return send(404, {})
    if (operation === 'register') {
      if (password === 'rejected-by-auth-service') return send(422, {})
      if (user) return send(409, {})
      people.set(phone, user = { id: randomUUID(), phone, status: 'active', password })
    }
    if (!user) return send(401, {})
    if (operation === 'login' && user.password !== password) return send(401, {})
    if (user.status !== 'active') return send(403, {})
    return send(operation === 'register' ? 201 : 200, {
      ...(operation === 'login' ? { authenticated: true } : {}),
      user: { id: user.id, phone, status: user.status },
    })
  })
  return { people, counts, ready, received }
}

const cookie = (response, name) => response.headers.getSetCookie().find(value => value.startsWith(name + '=')).split(';')[0]

test('phone and username sign-in use one authentication call and separate tenant workspaces', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-multiuser-test-'))
  const mock = mockAuth()
  const authService = await mock.ready
  t.after(authService.close)
  let dispatch
  let dispose
  const web = await service((req, res) => {
    dispatch.http(req, res, ({ publicIndex } = {}) => res.end(publicIndex ? 'login page' : 'asset'))
  })
  t.after(async () => { await dispose(); await web.close(); await rm(root, { recursive: true, force: true }) })
  const businessKey = 'local-a2a-fixture-password-for-test'
  const adminSecret = 'local-admin-fixture-password-for-test'
  const stateRoot = join(root, 'state')
  const workspaceRoot = join(root, 'workspaces')
  await mkdir(workspaceRoot)
  apply({
    effect(run) { dispose = run() },
    logger: { warn() {} },
    webServer: { registerDispatch(value) { dispatch = value; return () => {} } },
  }, {
    allowUnconfined: true, publicOrigin: web.origin, authOrigin: authService.origin,
    authClient: 'harness-test', authSecret: 'local-authService-fixture-password-for-test',
    worker: { command: process.execPath, args: [fileURLToPath(new URL('./worker.mjs', import.meta.url))] },
    stateRoot, workspaceRoot, adminSecret, a2aClients: { fixture: businessKey },
  })
  const get = (path, token) => fetch(web.origin + path, { headers: token ? { cookie: token } : undefined })
  assert.equal(await (await get('/')).text(), 'login page')
  assert.equal((await get('/api/file')).status, 401)
  assert.equal((await get('/connect?token=fake')).status, 404)

  const response = await get('/__gw/csrf')
  const csrf = (await response.json()).token
  const csrfCookie = cookie(response, 'dsh-multiuser-csrf')
  const send = (op, body, token = '') => fetch(web.origin + '/__gw/' + op, {
    method: 'POST', headers: { origin: web.origin, 'content-type': 'application/json', cookie: [csrfCookie, token].filter(Boolean).join('; ') },
    body: JSON.stringify({ ...body, csrf }),
  })
  const phoneA = '13800000001'
  const phoneB = '13800000002'
  const password = 'test-fixture-password'
  const register = (username, secret = password) => send('register', { username, password: secret })
  const [a, b] = await Promise.all([register(phoneA), register(phoneB)])
  assert.equal(a.status, 201)
  assert.equal(b.status, 201)
  const tenantDirectories = await readdir(workspaceRoot)
  assert.deepEqual(tenantDirectories.sort(), [phoneA, phoneB])
  for (const directory of tenantDirectories) {
    assert.deepEqual(await readdir(join(workspaceRoot, directory)), ['workspace'])
  }
  assert.equal((await register(phoneA)).status, 409)
  assert.equal(mock.counts.get('login'), undefined)
  const tokenB = cookie(b, 'dsh-multiuser')
  const logIn = () => send('login', { username: phoneA, password })
  const login = await logIn()
  assert.equal(login.status, 200)
  const tokenA = cookie(login, 'dsh-multiuser')

  const write = (token, body) => fetch(web.origin + '/api/file', { method: 'POST', body, headers: { cookie: token } })
  assert.equal((await write(tokenA, 'private A')).status, 201)
  assert.equal((await write(tokenB, 'private B')).status, 201)
  const dataA = await (await get('/api/file', tokenA)).json()
  const dataB = await (await get('/api/file', tokenB)).json()
  assert.equal(dataA.file, 'private A')
  assert.equal(dataB.file, 'private B')
  assert.notEqual(dataA.tenant, dataB.tenant)
  assert.deepEqual((await get('/api/file', tokenA)).headers.getSetCookie(), [])
  const a2a = await fetch(web.origin + '/a2a/conversations?user_phone=' + phoneB, {
    headers: { authorization: 'Bearer ' + businessKey, 'x-a2a-client-id': 'fixture', [tenantUserHeader]: dataA.accountId },
  })
  assert.equal(a2a.status, 200)
  assert.deepEqual(await a2a.json(), dataB)
  assert.equal((await get('/__gw/status', tokenA)).status, 200)
  assert.equal(mock.counts.get('login'), 1)

  const stream = await get('/api/stream', tokenA)
  const reader = stream.body.getReader()
  assert.equal(Buffer.from((await reader.read()).value).toString(), 'data: ready\n\n')
  assert.equal((await send('logout', {}, tokenA)).status, 200)
  await assert.rejects(reader.read())
  assert.equal((await get('/api/file', tokenA)).status, 401)
  const renewed = await logIn()
  const tokenAfter = cookie(renewed, 'dsh-multiuser')
  const after = await (await get('/api/file', tokenAfter)).json()
  assert.equal(after.tenant, dataA.tenant)
  assert.equal(after.file, dataA.file)
  assert.equal(after.accountId, dataA.accountId)
  assert.equal(mock.counts.get('login'), 2)
  assert.equal((await get('/__gw/status', tokenB)).status, 200)
  mock.people.get(phoneB).status = 'disabled'
  assert.equal((await get('/__gw/status', tokenB)).status, 200)
  assert.equal((await send('login', { username: phoneB, password })).status, 403)
  const rejected = await register('NeedCheck', 'rejected-by-auth-service')
  assert.equal(rejected.status, 400)
  assert.equal((await rejected.json()).code, 'invalid_registration')
  assert.deepEqual((await readdir(workspaceRoot)).sort(), tenantDirectories)
  assert.deepEqual(Object.fromEntries(mock.counts), { register: 4, login: 3 })

  const usernameRegistered = await register('admin123')
  assert.equal(usernameRegistered.status, 201)
  const username = await usernameRegistered.json()
  assert.equal(username.user, 'admin123')
  assert.deepEqual(await readdir(join(workspaceRoot, 'admin123')), ['workspace'])
  assert.equal((await register('admin123')).status, 409)
  const uppercase = await register('Admin123')
  assert.equal(uppercase.status, 201)
  const uppercaseIdentity = await uppercase.json()
  assert.equal(uppercaseIdentity.user, 'Admin123')
  assert.notEqual(uppercaseIdentity.userId, username.userId)

  const rawUsername = ' ../组1 '
  const shortPassword = ' p '
  const symbols = await register(rawUsername, shortPassword)
  assert.equal(symbols.status, 201)
  assert.equal((await symbols.json()).user, '../组1')
  assert.deepEqual(mock.received.at(-1), { phone: rawUsername, password: shortPassword })
  assert.deepEqual((await readdir(root)).sort(), ['state', 'workspaces'])
  const hashedDirectories = (await readdir(workspaceRoot)).filter(name => name.startsWith('~'))
  assert.equal(hashedDirectories.length, 2)
  for (const name of hashedDirectories) {
    assert.match(name, /^~[a-f0-9]{64}$/u)
    assert.deepEqual(await readdir(join(workspaceRoot, name)), ['workspace'])
  }

  assert.equal(mock.counts.get('login'), 3)
  const usernameLogin = await send('login', { username: 'admin123', password })
  assert.equal(usernameLogin.status, 200)
  assert.deepEqual(await usernameLogin.json(), username)
  const usernameToken = cookie(usernameLogin, 'dsh-multiuser')
  assert.equal((await get('/__gw/status', usernameToken)).status, 200)
  const uppercaseLogin = await send('login', { username: 'Admin123', password })
  assert.equal(uppercaseLogin.status, 200)
  assert.deepEqual(await uppercaseLogin.json(), uppercaseIdentity)
  const symbolsLogin = await send('login', { username: rawUsername, password: shortPassword })
  assert.equal(symbolsLogin.status, 200)
  assert.equal((await symbolsLogin.json()).user, '../组1')
  assert.deepEqual(mock.received.at(-1), { phone: rawUsername, password: shortPassword })
  assert.deepEqual(Object.fromEntries(mock.counts), { register: 8, login: 6 })

  const revoke = await fetch(web.origin + '/__gw/internal/account', {
    method: 'POST', headers: { authorization: 'Bearer ' + adminSecret, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'revoke', phone: 'admin123', userId: username.userId }),
  })
  assert.equal(revoke.status, 200)
  assert.equal((await get('/__gw/status', usernameToken)).status, 401)
  assert.equal((await get('/__gw/status', tokenAfter)).status, 200)
})

test('account layout opens an intact old Home on sign-in and creates new accounts beside it', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-multiuser-account-layout-'))
  const workspaceRoot = join(root, 'users')
  const stateRoot = join(root, 'state')
  const phone = '13800000008'
  const fresh = '13900000008'
  const partial = '13700000008'
  const password = 'fixture-password'
  const oldHome = join(workspaceRoot, phone)
  const oldWorkspace = join(oldHome, 'workspace')
  await mkdir(oldWorkspace, { recursive: true })
  await mkdir(join(oldHome, 'sessions'))
  await writeFile(join(oldHome, 'sessions', 'original.jsonl'), 'old history')
  await writeFile(join(oldWorkspace, 'shared-name.txt'), 'old workspace')
  await mkdir(join(workspaceRoot, partial))
  const mock = mockAuth()
  for (const account of [phone, partial]) {
    mock.people.set(account, { id: randomUUID(), phone: account, status: 'active', password })
  }
  const authService = await mock.ready
  let dispatch
  let dispose
  const web = await service((req, res) => dispatch.http(req, res, () => res.end('index')))
  t.after(async () => {
    await dispose?.()
    await web.close()
    await authService.close()
    await rm(root, { recursive: true, force: true })
  })
  apply({
    effect(run) { dispose = run() },
    logger: { warn() {} },
    webServer: { registerDispatch(value) { dispatch = value; return () => {} } },
  }, {
    allowUnconfined: true, publicOrigin: web.origin, authOrigin: authService.origin,
    authClient: 'harness-test', authSecret: 'local-authService-fixture-password-for-test',
    worker: { command: process.execPath, args: [fileURLToPath(new URL('./worker.mjs', import.meta.url))] },
    stateRoot, workspaceRoot, workspaceLayout: 'account',
  })
  const csrf = await fetch(web.origin + '/__gw/csrf')
  const csrfCookie = cookie(csrf, 'dsh-multiuser-csrf')
  const token = (await csrf.json()).token
  const send = (operation, username) => fetch(web.origin + '/__gw/' + operation, {
    method: 'POST', headers: { origin: web.origin, 'content-type': 'application/json', cookie: csrfCookie },
    body: JSON.stringify({ username, password, csrf: token }),
  })
  const collision = await send('register', ' ' + phone + ' ')
  assert.equal(collision.status, 409)
  assert.equal((await collision.json()).code, 'account_directory_conflict')
  assert.equal(mock.counts.get('register'), undefined)
  const login = await send('login', ' ' + phone + ' ')
  assert.equal(login.status, 200)
  const original = await fetch(web.origin + '/api/file', { headers: { cookie: cookie(login, 'dsh-multiuser') } })
  assert.equal((await original.json()).file, 'old workspace')
  assert.equal((await send('register', fresh)).status, 201)
  const missing = await send('login', partial)
  assert.equal(missing.status, 503)
  assert.equal((await missing.json()).code, 'workspace_unavailable')
  assert.deepEqual(await readdir(join(workspaceRoot, partial)), [])
  const store = new TenantStore(stateRoot, workspaceRoot, { workspaceLayout: 'account' })
  try {
    assert.equal(store.byPhone(phone).home, join(store.workspaces, phone))
    assert.equal(await readFile(join(store.byPhone(phone).home, 'sessions', 'original.jsonl'), 'utf8'), 'old history')
    const tenant = store.byPhone(fresh)
    assert.equal(tenant.home, join(store.workspaces, fresh))
    assert.equal(tenant.workspace, join(tenant.home, 'workspace'))
    assert.equal((await readdir(stateRoot)).includes('homes'), false)
  } finally { store.close() }
  mock.people.get(phone).id = randomUUID()
  assert.equal((await send('login', phone)).status, 409)
})

test('verified legacy workspace is dry-run first and is imported idempotently', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-multiuser-migration-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const input = join(root, 'verified.json')
  const config = { input, legacyRoot: join(root, 'legacy'), stateRoot: join(root, 'state'), workspaceRoot: join(root, 'new') }
  const phone = '13800000003'
  const userId = randomUUID()
  const workspace = join(config.legacyRoot, phone, 'workspace')
  const ctx = { logger: { info() {} } }
  await mkdir(workspace, { recursive: true })
  await writeFile(input, JSON.stringify([{ phone, userId }]))
  migrate(ctx, config)
  assert.deepEqual((await readdir(root)).sort(), ['legacy', 'verified.json'])
  migrate(ctx, { ...config, commit: true })
  migrate(ctx, { ...config, commit: true })
  const store = new TenantStore(config.stateRoot, config.workspaceRoot)
  try {
    assert.equal(store.ensure({ phone, id: userId }).workspace, workspace)
    assert.throws(() => store.ensure({ phone, id: randomUUID() }), /identity_conflict/)
  } finally { store.close() }
})

test('upgrades old browser sessions without changing tickets or workspace ownership', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-multiuser-session-upgrade-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const state = join(root, 'state')
  const workspaces = join(root, 'workspaces')
  const identity = { phone: '13800000004', id: randomUUID() }
  const initial = new TenantStore(state, workspaces)
  let tenant
  let token
  try {
    tenant = initial.ensure(identity)
    const originalWorkspace = join(workspaces, tenant.id)
    await mkdir(originalWorkspace)
    initial.db.prepare('UPDATE tenants SET workspace=? WHERE id=?').run(originalWorkspace, tenant.id)
    tenant = initial.byPhone(tenant.phone)
    token = initial.issue(tenant, Date.now() + 60000)
    initial.db.exec('ALTER TABLE browser_sessions ADD COLUMN ' + legacySessionVersionColumn + ' INTEGER NOT NULL DEFAULT 7; PRAGMA user_version=2')
  } finally { initial.close() }
  const upgraded = new TenantStore(state, workspaces)
  try {
    const session = upgraded.session(token)
    assert.equal(session.id, tenant.id)
    assert.equal(session.workspace, tenant.workspace)
    assert.equal(upgraded.ensure(identity).workspace, tenant.workspace)
    assert.equal(Object.hasOwn(session, legacySessionVersionColumn), false)
    assert.equal(upgraded.db.prepare('PRAGMA user_version').get().user_version, 3)
  } finally { upgraded.close() }
})
