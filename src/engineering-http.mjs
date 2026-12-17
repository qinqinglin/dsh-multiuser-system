/** Bounded JSON requests to an operator-configured engineering service. */

export function engineeringEndpoint(value) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Engineering service requires an HTTP(S) base URL without credentials, query or fragment')
  }
  return url.href.replace(/\/+$/u, '')
}

export async function engineeringPost(endpoint, path, input, signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const response = await fetch(endpoint + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`Engineering service ${path} returned HTTP ${response.status}`)
  }
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > 4 * 1024 * 1024) throw new Error('Engineering service response exceeds 4 MiB')
    chunks.push(chunk)
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Engineering service did not return a JSON object')
  return data
}

export function artifactUrl(value, endpoint) {
  if (typeof value !== 'string' || value.length === 0) return null
  const url = URL.parse(value, endpoint + '/')
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
}
