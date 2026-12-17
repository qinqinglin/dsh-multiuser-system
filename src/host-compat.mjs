/** Resolve the Bell Harness workspace runtime used by single-process profiles. */

import { existsSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import * as tenantDynamics from './tenant-dynamics.mjs'

export async function loadHost(ctx) {
  const anchor = ctx.get('profileContext')?.installAnchor
  if (typeof anchor !== 'string') throw new Error('multiuser: a Bell Harness Web profile is required')
  const root = resolve(dirname(anchor), '../..')
  const entry = 'packages/boot/app-boot/src/index.ts'
  if (!existsSync(join(root, entry))) throw new Error('multiuser: the single-process bundle requires a Bell Harness checkout')
  const paths = {
    boot: entry,
    gateway: 'packages/api/gateway/src/stream-server.ts',
    gatewayService: 'packages/api/gateway/src/index.ts',
    bridge: 'packages/client/connection/src/http-bridge.ts',
    errors: 'packages/typert/protocol/src/index.ts',
    env: 'packages/util/launch-environment/src/index.ts',
    a2a: 'packages/a2a/a2a-server/src/index.ts',
    fs: 'packages/fs/fs/src/index.ts',
    fsLocal: 'packages/fs/fs-local/src/index.ts',
    subprocess: 'packages/subprocess/subprocess/src/index.ts',
    bashSandbox: 'packages/shell/bash-sandbox/src/index.ts',
    settings: 'packages/settings/settings/src/index.ts',
    editor: 'packages/boot/config-editor/src/index.ts',
    writer: 'packages/util/atomic-write/src/index.ts',
    ptcRuntime: 'packages/ptc-runtime/ptc-runtime/src/index.ts',
    ptcBindings: 'packages/ptc-runtime/ptc-runtime-node/src/bindings.ts',
    ptcOutput: 'packages/ptc-runtime/ptc-runtime-node/src/output-ledger.ts',
    workflowGuest: 'packages/workflow/workflow-ptc/src/guest-source.ts',
    values: 'packages/util/values/src/index.ts',
    tools: 'packages/core/tools/src/index.ts',
    instructions: 'packages/context/agent-instructions/src/index.ts',
    skills: 'packages/skill/skill-filesystem/src/index.ts',
    simulation: 'packages/extensions/tool-simulation/src/index.ts',
    dynamics: 'packages/mechanical/dynamics-simulation/src/tool.ts',
    cad: 'packages/extensions/tool-cad/src/index.ts',
    cae: 'packages/extensions/tool-cae/src/index.ts',
    drawing: 'packages/mechanical/tool-dxf-export/src/artisan.ts',
  }
  const modules = Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([id, path]) =>
    [id, await import(pathToFileURL(join(root, path)).href)])))
  const webBase = pathToFileURL(join(root, 'packages/bundle/web-app') + sep).href
  const pluginBase = pathToFileURL(dirname(anchor) + sep).href
  return { root, anchor, webBase, pluginBase, tenantDynamics, ...modules }
}
