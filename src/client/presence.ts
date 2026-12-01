/** Page-open presence, independent of model work. Closing the last page expires on the server lease. */
export function startPresence(fetcher: typeof fetch = fetch, onUnauthorized?: () => void): () => void {
  const controller = new AbortController()
  let busy = false
  const pulse = async () => {
    if (busy || controller.signal.aborted) return
    busy = true
    try {
      const response = await fetcher('/bell-client/usage/heartbeat', {
        method: 'POST', credentials: 'include', headers: { 'X-Bell-Presence': '1' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      if (response.status === 401 && !controller.signal.aborted) onUnauthorized?.()
    } catch { /* Failed or cancelled heartbeats never accrue online time. */ }
    finally { busy = false }
  }
  void pulse()
  const timer = setInterval(() => { void pulse() }, 30000)
  return () => { clearInterval(timer); controller.abort() }
}
