/** Adapt the native workflow engine to the tenant's QuickJS execution service. */

export const inject = ['multiuserHost', 'tenantProgramRuntime']

const vmImport = 'import * as vm from "node:vm";'
const guestExport = 'export { runWorkflowGuest };'
const memoryVm = `const vm = {
  createContext: () => Object.create(null),
  Script: class {
    constructor(source) {
      this.execute = new Function('agent', 'parallel', 'pipeline', 'phase', 'log', 'args', '"use strict"; return (' + source + ')');
    }
    runInContext({ agent, parallel, pipeline, phase, log, args }) {
      return this.execute(agent, parallel, pipeline, phase, log, args);
    }
  },
};`

export function workflowGuestProgram(source) {
  if (!source.startsWith(vmImport) || !source.includes(guestExport)) throw new Error('The host workflow guest format changed')
  const guest = source.replace(vmImport, memoryVm).replace(guestExport, '')
  return `const host = workflowHost; delete globalThis.workflowHost;\n${guest}\nreturn await runWorkflowGuest(host);`
}

export function apply(ctx) {
  const { workflowGuest } = ctx.multiuserHost
  const runtime = ctx.tenantProgramRuntime
  const source = workflowGuest.WORKFLOW_GUEST_SOURCE
  const nativeProgram = `const { runWorkflowGuest } = await import(${JSON.stringify(`data:text/javascript,${encodeURIComponent(source)}`)}); return await runWorkflowGuest(workflowHost);`
  const program = workflowGuestProgram(source)
  ctx.provide('ptcRuntime', {
    language: runtime.language,
    programFormat: runtime.programFormat,
    sandboxMode: 'workspace-write',
    resolve(request) {
      if (request.program !== nativeProgram || request.bindings.length !== 1 || request.bindings[0].global !== 'workflowHost') {
        throw new Error('Only the native workflow program is admitted by this executor')
      }
      return runtime.resolve({ ...request, program, sandboxPolicy: undefined, timeoutMs: runtime.timeout.maxMs, transientBindings: true })
    },
    run: spec => runtime.run(spec),
  })
}
