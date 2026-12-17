/** The shared Web PTC provider executes each tool program in a fresh QuickJS worker. */

import { stripTypeScriptTypes } from 'node:module'
import { Worker } from 'node:worker_threads'

const active = new Set()
const channelBytes = 1024 * 1024
const maxCalls = 200

export const inject = ['multiuserHost', 'tenantHome']

export function apply(ctx, config) {
  const { ptcRuntime, ptcBindings, ptcOutput, values } = ctx.multiuserHost
  return ctx.plugin(class TenantPtc extends ptcRuntime.PtcRuntime {
    language = 'typescript'
    isolation = 'worker-thread'
    running = new Map()

    constructor(ctx) {
      super(ctx)
      ctx.provide('tenantProgramRuntime', this)
      ctx.effect(() => async () => {
        const runs = [...this.running.values()]
        await Promise.all(runs.map(stop => stop('abort', 'Tenant PTC runtime closed')))
      })
    }

    get timeout() { return { defaultMs: config.defaultTimeoutMs, maxMs: config.maxTimeoutMs } }
    get executionInstructions() { return 'Use the provided tools for workspace actions. Node globals, imports and network APIs are unavailable. Each run starts fresh.' }

    resolve(request) {
      const { timeoutMs = config.defaultTimeoutMs } = request
      if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || request.sandboxPolicy !== undefined) {
        throw new Error('Tenant PTC requires a finite timeout and uses the current tool permissions')
      }
      return { ...request, cwd: request.cwd ?? config.cwd, timeoutMs: Math.min(timeoutMs, config.maxTimeoutMs) }
    }

    async run(spec) {
      const logs = []
      const output = new ptcOutput.OutputLedger(config.maxOutputBytes)
      const fail = (kind, message) => output.failure(logs, { kind, message })
      const namespaces = ptcBindings.validateBindings(spec)
      if (spec.signal?.aborted) return fail('abort', 'Tenant PTC run was cancelled')
      if (active.size >= config.maxConcurrentRuns) return fail('worker-exit', 'Tenant PTC is busy; retry when a run finishes')
      if (Buffer.byteLength(spec.program) > config.maxProgramBytes) return fail('protocol', 'Tenant PTC program exceeds its size limit')
      let code
      try {
        code = stripTypeScriptTypes(`(async function () {\n${spec.program}\n})`, { mode: 'strip' })
      } catch (error) {
        return fail('exception', error.message)
      }

      const workerData = { code, timeoutMs: spec.timeoutMs, channelBytes, maxCalls, memoryBytes: config.memoryBytes,
        transientBindings: spec.transientBindings === true,
        bindings: [...namespaces.values()].map(({ global, errorClass, functions }) => ({ global, errorClass, names: Object.keys(functions) })) }
      let worker
      try {
        worker = new Worker(new URL('./tenant-ptc-worker.mjs', import.meta.url), { workerData, execArgv: [], env: {},
          resourceLimits: { maxOldGenerationSizeMb: 48, stackSizeMb: 2 } })
      } catch (error) {
        return fail('worker-exit', error.message)
      }
      active.add(worker)
      return new Promise(resolve => {
        let stopping
        let calls = 0
        const finish = result => {
          if (stopping) return stopping
          clearTimeout(timer)
          spec.signal?.removeEventListener('abort', onAbort)
          stopping = worker.terminate().then(() => result, error => fail('worker-exit', error.message)).then(result => {
            this.running.delete(worker)
            active.delete(worker)
            resolve(result)
          })
          return stopping
        }
        const stop = (kind, message) => finish(fail(kind, message))
        const onAbort = () => stop('abort', 'Tenant PTC run was cancelled')
        const timer = setTimeout(() => stop('timeout', `Tenant PTC exceeded ${spec.timeoutMs} ms`), spec.timeoutMs)
        this.running.set(worker, stop)
        worker.on('error', error => stop('worker-exit', error.message))
        worker.on('exit', status => stop('worker-exit', `Tenant PTC worker exited (${status})`))
        worker.on('message', message => {
          if (stopping) return
          if (message.type === 'log') {
            if (!output.admit(message.text, logs)) finish(output.limit(logs))
          } else if (message.type === 'done') {
            finish(output.success(logs, message.json === undefined ? undefined : JSON.parse(message.json)))
          } else if (message.type === 'failed') {
            stop(message.kind, message.message)
          } else if (message.type === 'call' && ++calls <= maxCalls) {
            const functions = namespaces.get(message.global)?.functions
            const binding = functions && Object.hasOwn(functions, message.name) ? functions[message.name] : undefined
            Promise.resolve().then(async () => {
              if (stopping) return
              if (!binding) throw new Error('Tool is unavailable in this run')
              const result = values.snapshotJsonValue(await binding(JSON.parse(message.json)))
              if (result === undefined) throw new Error('Tool response must be JSON')
              const payload = JSON.stringify({ ok: true, value: result })
              if (Buffer.byteLength(payload) > channelBytes) throw new Error('Tool response exceeds the PTC transfer limit')
              if (!stopping) worker.postMessage({ id: message.id, payload })
            }).catch(error => {
              const diagnostic = (error instanceof Error ? error.message : String(error)).slice(0, 4096)
              if (!stopping) worker.postMessage({ id: message.id, payload: JSON.stringify({ ok: false, message: diagnostic }) })
            })
          } else {
            stop('protocol', 'Tenant PTC exceeded the tool call limit')
          }
        })
        spec.signal?.addEventListener('abort', onAbort, { once: true })
        if (spec.signal?.aborted) onAbort()
      })
    }
  })
}
