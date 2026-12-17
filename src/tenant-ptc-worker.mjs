/** Bridge JSON between QuickJS and a single run's host tool bindings. */

import { parentPort, workerData } from 'node:worker_threads'
import { getQuickJS } from 'quickjs-emscripten'

const { bindings, code, timeoutMs, channelBytes, maxCalls, memoryBytes, transientBindings } = workerData
const deadline = performance.now() + timeoutMs
const runtime = (await getQuickJS()).newRuntime()
runtime.setMemoryLimit(memoryBytes)
runtime.setMaxStackSize(512 * 1024)
runtime.setInterruptHandler(() => performance.now() >= deadline)
const vm = runtime.newContext()
const pending = new Map()
let nextId = 0
let logBytes = 0

function install(name, fn) {
  vm.newFunction(name, fn).consume(handle => vm.setProp(vm.global, name, handle))
}

function messageOf(error) {
  return (typeof error?.message === 'string' ? error.message : 'QuickJS execution failed').slice(0, 4096)
}

function fail(error) {
  parentPort.postMessage({ type: 'failed', kind: performance.now() >= deadline ? 'timeout' : 'exception', message: messageOf(error) })
  parentPort.close()
}

install('__tenantCall', (group, tool, input) => {
  const json = vm.getString(input)
  if (Buffer.byteLength(json) > channelBytes || nextId >= maxCalls) throw new Error('PTC tool transfer limit exceeded')
  const id = ++nextId
  const promise = vm.newPromise()
  pending.set(id, promise)
  parentPort.postMessage({ type: 'call', id, global: vm.getString(group), name: vm.getString(tool), json })
  return promise.handle
})

install('__tenantLog', input => {
  const text = vm.getString(input)
  logBytes += Buffer.byteLength(text) + 1
  if (logBytes > channelBytes) throw new Error('PTC log transfer limit exceeded')
  parentPort.postMessage({ type: 'log', text })
})

function pump() {
  const result = runtime.executePendingJobs()
  if (result.error) result.error.consume(handle => fail(vm.dump(handle)))
}

parentPort.on('message', ({ id, payload }) => {
  const promise = pending.get(id)
  if (!promise) return
  pending.delete(id)
  vm.newString(payload).consume(handle => promise.resolve(handle))
  promise.dispose()
  pump()
})

try {
  const installBindings = `(() => {
    const call = globalThis.__tenantCall, log = globalThis.__tenantLog;
    delete globalThis.__tenantCall; delete globalThis.__tenantLog;
    const { parse, stringify } = JSON;
    const encode = (value) => stringify(value, (_, v) => {
      if (['undefined','function','symbol','bigint'].includes(typeof v) ||
          (typeof v === 'number' && !Number.isFinite(v))) throw new Error('Expected a JSON value');
      return v;
    });
    for (const { global, errorClass, names } of ${JSON.stringify(bindings)}) {
      const group = Object.create(null);
      const Rejected = errorClass ? class extends Error {
        constructor(tool, message) {
          super(message);
          Object.defineProperties(this, { name: { value: errorClass.name }, [errorClass.memberNameProperty]: { value: tool } });
        }
      } : Error;
      if (errorClass) Object.defineProperty(globalThis, errorClass.name, { value: Rejected });
      for (const name of names) group[name] = async (input = {}) => {
        const response = parse(await call(global, name, encode(input)));
        if (response.ok) return response.value;
        throw errorClass ? new Rejected(name, response.message) : new Error(response.message);
      };
      Object.defineProperty(globalThis, global, { value: Object.freeze(group), configurable: ${transientBindings === true} });
    }
    const print = (...values) => log(values.map(value => typeof value === 'string' ? value : String(value === undefined ? value : encode(value))).join(' '));
    Object.defineProperty(globalThis, 'console', { value: Object.freeze({ log: print, info: print, warn: print, error: print, debug: print }) });
    return encode;
  })()`
  // Compile the program separately from the private bridge setup.
  const encode = vm.unwrapResult(vm.evalCode(installBindings))
  const program = vm.unwrapResult(vm.evalCode(code, 'ptc.js', { type: 'global', strict: true }))
  const promise = program.consume(handle => vm.unwrapResult(vm.callFunction(handle, vm.undefined)))
  const completion = vm.resolvePromise(promise)
  promise.dispose()
  pump()
  const value = vm.unwrapResult(await completion)
  const json = value.consume(handle => vm.typeof(handle) === 'undefined' ? undefined
    : vm.unwrapResult(vm.callFunction(encode, vm.undefined, handle)).consume(result => vm.getString(result)))
  encode.dispose()
  if (json !== undefined && Buffer.byteLength(json) > channelBytes) {
    parentPort.postMessage({ type: 'failed', kind: 'output-limit', message: 'PTC result exceeds its transfer limit' })
  } else {
    parentPort.postMessage({ type: 'done', json })
  }
  parentPort.close()
} catch (error) {
  fail(error)
}
