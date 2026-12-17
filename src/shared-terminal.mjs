/** Workspace commands for the tenant terminal protocol, with no host executable dispatch. */

import { constants } from 'node:fs'
import { mkdir, open, opendir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { PassThrough } from 'node:stream'

const profile = 'workspace-shell'
const maxInput = 8192
const maxOutput = 32 * 1024
const help = 'Commands: pwd, ls [path], cd [path], cat <file>, mkdir <name>, echo <text>, clear, exit'

/** Validate both the requested path and its resolved target against a tenant's root. */
export async function scopedPath(root, cwd, path) {
  const check = candidate => {
    const local = relative(root, candidate)
    if (isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) {
      throw new Error('Path is outside this workspace')
    }
    return candidate
  }
  return check(await realpath(check(resolve(cwd, path))))
}

class WorkspaceTerminal {
  pid = 0
  output = new PassThrough()
  completion = Promise.withResolvers()
  done = this.completion.promise
  line = ''
  revision = 0
  closed = false
  writes = Promise.resolve()

  constructor(root, cwd) {
    this.root = root
    this.cwd = cwd
    this.output.write(help + '\r\n> ')
  }

  write(data) {
    const pending = this.writes.then(() => this.input(data))
    this.writes = pending.catch(() => this.finish(1))
    return pending
  }

  async input(data) {
    for (const char of data.replaceAll('\r\n', '\r')) {
      if (this.closed) return
      if (char === '\x03' || char === '\x15') {
        this.line = ''
        this.output.write('^C\r\n> ')
      } else if (char === '\x7f' || char === '\b') {
        if (this.line) this.output.write('\b \b')
        this.line = this.line.slice(0, -1)
      } else if (char === '\r' || char === '\n') {
        const line = this.line.trim()
        this.line = ''
        this.output.write('\r\n')
        try { await this.execute(line) }
        catch (error) {
          const message = error.code ? 'Workspace operation failed (' + error.code + ')' : error.message
          if (!this.closed) this.output.write(message + '\r\n')
        }
        if (!this.closed) this.output.write('> ')
      } else if (char >= ' ' && this.line.length < maxInput) {
        this.line += char
        this.output.write(char)
      }
    }
    this.revision++
  }

  async execute(line) {
    const [cmd] = line.split(/\s+/u, 1)
    const arg = line.slice(cmd.length).trim().replace(/^(['"])(.*)\1$/u, '$2')
    const path = (part = arg || '.') => scopedPath(this.root, this.cwd, part)
    const print = value => { if (!this.closed) this.output.write(value + '\r\n') }
    switch (cmd) {
      case '': return
      case 'help': return print(help)
      case 'pwd': return print(this.cwd)
      case 'echo': return print(arg)
      case 'clear': return this.output.write('\x1b[2J\x1b[H')
      case 'exit': return this.finish(0)
      case 'cd': {
        const target = arg ? await path() : this.root
        if (!(await stat(target)).isDirectory()) throw new Error('Expected a directory')
        this.cwd = target
        return
      }
      case 'ls': {
        const dir = await opendir(await path())
        let size = 0
        for await (const entry of dir) {
          size += Buffer.byteLength(entry.name) + 2
          if (size > maxOutput) return print('Listing truncated')
          print(entry.name.replace(/[\x00-\x1f\x7f]/gu, '?'))
        }
        return
      }
      case 'cat': {
        if (!arg) throw new Error('Usage: cat <file>')
        const target = await path()
        const info = await stat(target)
        if (!info.isFile() || info.nlink !== 1) throw new Error('Expected a regular, unlinked file')
        const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
        try {
          const opened = await file.stat()
          if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== info.dev || opened.ino !== info.ino) {
            throw new Error('File changed before it could be read')
          }
          const buffer = Buffer.alloc(maxOutput)
          const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
          print(buffer.subarray(0, bytesRead).toString('utf8').replace(/[^\P{Cc}\t\r\n]/gu, '?'))
        } finally { await file.close() }
        return
      }
      case 'mkdir': {
        if (!arg || arg === '.' || arg === '..' || /[\\/:\x00-\x1f]/u.test(arg)) {
          throw new Error('Usage: mkdir <single directory name>')
        }
        await mkdir(resolve(await path('.'), arg))
        return
      }
      default: return print('Command unavailable. Type help for workspace commands.')
    }
  }

  async resize() {}
  async inspectForeground() { return undefined }
  async inspectActivity() { return { state: 'unknown', revision: this.revision } }
  async signalForeground() { throw new Error('No host foreground process') }
  async terminate() {
    this.finish(0)
    await this.writes
  }

  finish(exitCode) {
    if (this.closed) return
    this.closed = true
    this.output.end()
    this.completion.resolve({ exitCode, signal: null })
  }
}

/** Run a workspace command without a host shell executable. */
export async function runWorkspaceCommand(root, cwd, command) {
  const terminal = new WorkspaceTerminal(root, await scopedPath(root, root, cwd))
  terminal.output.read()
  try {
    await terminal.execute(command)
    return terminal.output.read()?.toString('utf8') ?? ''
  } finally {
    await terminal.terminate()
  }
}

/** Publish the tenant's scoped terminal provider to the standard terminal controller. */
export function apply(ctx, { root }) {
  const { SubprocessRuntime, SubprocessExecutableNotFoundError } = ctx.multiuserHost.subprocess
  class WorkspaceSubprocess extends SubprocessRuntime {
    async terminalEnvironment(signal) {
      signal?.throwIfAborted()
      return { platform: process.platform === 'win32' ? 'windows' : 'linux', defaultShell: profile }
    }

    async resolveExecutable(command, _env, signal) {
      signal?.throwIfAborted()
      if (command !== profile) throw new SubprocessExecutableNotFoundError(command)
      return profile
    }

    spawn() { throw new Error('Host process execution is unavailable in this workspace terminal') }

    async spawnTerminal({ cwd, argv, signal }) {
      await this.resolveExecutable(argv[0], undefined, signal)
      const directory = await scopedPath(root, root, cwd)
      signal?.throwIfAborted()
      return new WorkspaceTerminal(root, directory)
    }
  }
  return ctx.plugin(WorkspaceSubprocess)
}
