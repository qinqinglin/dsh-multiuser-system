/** Mount trusted deployment routes behind the authenticated tenant dispatcher. */

function validRoute({ kind, path, handler }) {
  if (!['exact', 'prefix'].includes(kind) || typeof handler !== 'function'
    || typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')
    || /[\\?#]|%(?:2f|5c|00|25)/iu.test(path)) return false
  if (kind === 'prefix' && path.endsWith('/')) return false
  return new URL(path, 'http://shared-tenant').pathname === path
}

function presentHost(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { allow: 'GET, HEAD' }).end()
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
  return res.end(req.method === 'GET' ? JSON.stringify({ name: 'Web', available: false, fileManager: null }) : undefined)
}

export function tenantRoutes() {
  const desktop = { kind: 'exact', path: '/api/present.host', handler: presentHost }
  const routes = new Map([[desktop.path, desktop]])
  return {
    register(route) {
      // Shared tenants authenticate RPCs at the multi-user gateway.
      if (route.kind === 'prefix' && route.path === '/api') return () => {}
      if (!validRoute(route) || routes.has(route.path)) throw new Error(`Unsupported or duplicate tenant route ${route.path}`)
      routes.set(route.path, route)
      return () => { if (routes.get(route.path) === route) routes.delete(route.path) }
    },
    match(path) {
      let route = routes.get(path)
      if (route === undefined) {
        for (const row of routes.values()) {
          if (row.kind === 'prefix' && path.startsWith(row.path + '/') && (route === undefined || row.path.length > route.path.length)) {
            route = row
          }
        }
      }
      if (!route) return undefined
      return async (req, res) => {
        const writeHead = res.writeHead
        res.writeHead = function (status, message, fields) {
          const headers = typeof message === 'string' ? fields : message
          const own = Object.fromEntries(Object.entries(headers ?? {}).filter(([name]) => name.toLowerCase() !== 'cache-control'))
          return typeof message === 'string'
            ? writeHead.call(this, status, message, { ...own, 'cache-control': 'private, no-store' })
            : writeHead.call(this, status, { ...own, 'cache-control': 'private, no-store' })
        }
        res.setHeader('cache-control', 'private, no-store')
        try { await route.handler(req, res) }
        finally { res.writeHead = writeHead }
      }
    },
  }
}
