import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { test } from 'node:test'
import { structuralUrdf } from '../src/tenant-dynamics.mjs'

test('keeps the robot structure and discards external geometry before solver submission', () => {
  const xml = '<robot name="robot&amp;one"><link name="base"><visual><geometry><mesh filename="package://model.stl"/></geometry></visual></link><joint name="pivot" type="fixed"><parent link="base"/><child link="tip"/></joint><link name="tip"/></robot>'
  const output = structuralUrdf(xml)
  assert.match(output, /robot&amp;one/u)
  assert.match(output, /joint name="pivot" type="fixed"/u)
  assert.doesNotMatch(output, /mesh|visual|package:/u)
  assert.throws(() => structuralUrdf('<!DOCTYPE robot><robot name="fixture"/>'), /document types/)
  assert.throws(() => structuralUrdf('<robot><link></robot>'))
})

test('runs a guest program through declared bindings and keeps host globals outside the guest', async () => {
  const worker = new Worker(new URL('../src/tenant-ptc-worker.mjs', import.meta.url), {
    execArgv: [], env: {}, workerData: {
      code: '(async function () { console.log("guest"); return { tool: await tools.read({ path: "owned" }), process: typeof process, require: typeof require, fetch: typeof fetch }; })',
      bindings: [{ global: 'tools', names: ['read'] }], timeoutMs: 1000, maxCalls: 20,
      channelBytes: 1024 * 1024, memoryBytes: 24 * 1024 * 1024,
    },
  })
  const messages = []
  let timer
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Guest did not exit')), 5000)
      worker.on('error', reject)
      worker.on('exit', status => status === 0 ? resolve() : reject(new Error(`Guest exited (${status})`)))
      worker.on('message', value => {
        messages.push(value)
        if (value.type === 'call') worker.postMessage({ id: value.id, payload: JSON.stringify({ ok: true, value: 'fixture' }) })
      })
    })
    assert.deepEqual(messages, [
      { type: 'log', text: 'guest' }, { type: 'call', id: 1, global: 'tools', name: 'read', json: '{"path":"owned"}' },
      { type: 'done', json: '{"tool":"fixture","process":"undefined","require":"undefined","fetch":"undefined"}' },
    ])
  } finally {
    clearTimeout(timer)
    await worker.terminate()
  }
})
