/** Register shell-compatible workspace commands using the tenant terminal. */

import { runWorkspaceCommand } from './shared-terminal.mjs'

export const inject = ['tools', 'workingDirectory', 'systemPrompt', 'sandboxPolicy', 'multiuserHost']
const powershell = new Map([['get-location', 'pwd'], ['get-childitem', 'ls'], ['get-content', 'cat'],
  ['write-output', 'echo'], ['pwd', 'pwd'], ['ls', 'ls'], ['dir', 'ls'], ['cat', 'cat'], ['echo', 'echo'], ['mkdir', 'mkdir']])
const bash = new Set(['pwd', 'ls', 'cat', 'echo', 'mkdir'])

export function apply(ctx, config) {
  const { name, root } = config
  const scoped = 'Workspace commands: pwd, ls [path], cat <file>, echo <text>, mkdir <directory>.'
  const commands = name === 'pwsh' ? `${scoped} Get-Location, Get-ChildItem, Get-Content and Write-Output are also accepted.` : scoped
  ctx.systemPrompt.section({ name: `shared-${name}`, order: 115, text: `${commands} Use the file tools for reading and editing, or the Code/PTC preset to combine tool calls.` })
  ctx.tools.register(ctx.multiuserHost.tools.defineTool({
    name,
    description: commands,
    parameters: { command: { type: 'string', required: true }, description: { type: 'string' } },
    output: { schema: { type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', required: true }, stdout: { type: 'string', required: true }, exitCode: { type: 'number', required: true },
    } }, render: (_args, value) => [{ type: 'text', text: `${value.stdout}\n[exit code: ${value.exitCode}]` }] },
    async execute(args, exec) {
      if (!exec.agent) throw new Error('Workspace commands require a session')
      const command = args.command.trim()
      if (!command || command.length > 8192 || /[\r\n\x00]/u.test(command)) throw new Error('Supply one workspace command')
      const verb = command.split(/\s+/u, 1)[0]
      const action = name === 'pwsh' ? powershell.get(verb.toLowerCase()) : bash.has(verb) ? verb : undefined
      if (!action) throw new Error(commands)
      if (action === 'mkdir' && ctx.sandboxPolicy.resolve({ session: exec.agent.session }).mode !== 'workspace-write') {
        throw new Error('Creating directories requires workspace-write permission')
      }
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      exec.signal.throwIfAborted()
      return { kind: 'foreground', stdout: await runWorkspaceCommand(root, cwd, action + command.slice(verb.length)), exitCode: 0 }
    },
  }))
}
