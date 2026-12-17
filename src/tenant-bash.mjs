/** Run native Bash with a separate mount and network namespace for each command. */

import { existsSync } from 'node:fs'
import { scopedPath } from './shared-terminal.mjs'

const runtimePaths = ['/usr/bin', '/usr/lib', '/usr/lib64', '/bin', '/lib', '/lib64']
const runner = '/usr/bin/bwrap'
const defaultPath = '/usr/bin:/bin'

/** Wrap a Bash command with the admitted tenant root and workspace home. */
export function tenantBashArgv(argv, { workspace, bashRoot }, mode, mounts = runtimePaths.filter(path => existsSync(path))) {
  const rootBind = mode === 'workspace-write' ? '--bind' : '--ro-bind'
  const temporaryDirectory = mode === 'workspace-write' ? '--tmpfs' : '--dir'
  return [
    runner, '--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL',
    '--clearenv', '--setenv', 'PATH', defaultPath, '--setenv', 'HOME', workspace,
    '--dev', '/dev', '--proc', '/proc', temporaryDirectory, '/tmp',
    ...mounts.flatMap(path => ['--ro-bind', path, path]),
    rootBind, bashRoot, bashRoot,
    '--remount-ro', '/',
    '--', ...argv,
  ]
}

export const inject = ['multiuserHost', 'subprocess', 'sandboxPolicy']

export async function apply(ctx, { workspace, bashRoot, ...config }) {
  const { SandboxBashExecutor } = ctx.multiuserHost.bashSandbox
  ctx.provide('sandbox', {
    async confine(argv, policy, signal) {
      signal?.throwIfAborted()
      if (policy.mode !== 'workspace-write' && policy.mode !== 'read-only') {
        throw new Error('Shared Web Bash requires tenant confinement')
      }
      return {
        argv: tenantBashArgv(argv, { workspace, bashRoot }, policy.mode),
        enforcement: 'full',
        denialSignatures: ['permission denied', 'read-only file system', 'operation not permitted'],
        runnerFailureRules: [{ fatalSignatures: ['bwrap:'] }],
      }
    },
  })
  class TenantBash extends SandboxBashExecutor {
    async execute(spec) {
      const { sandboxPolicy } = spec
      if (sandboxPolicy?.mode !== 'read-only' && sandboxPolicy?.mode !== 'workspace-write') {
        throw new Error('Shared Web Bash cannot request unrestricted filesystem access')
      }
      const workdir = await scopedPath(bashRoot, workspace, spec.workdir)
      return super.execute({
        ...spec, workdir, sandboxPolicy: { ...sandboxPolicy, workspaceRoot: bashRoot },
      })
    }
  }
  await ctx.plugin(TenantBash, { ...config, cwd: workspace })
}
