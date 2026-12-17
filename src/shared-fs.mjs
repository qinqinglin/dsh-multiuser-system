/** Tenant filesystem with separate read and workspace write roots. */

import { isAbsolute, relative, sep } from 'node:path'

function inside(root, path) {
  const local = relative(root, path)
  return local !== '..' && !local.startsWith('..' + sep) && !isAbsolute(local)
}

function containsTarget(root, { displayPath, targetKey }) {
  return inside(root, displayPath) && inside(root, targetKey)
}

function fileSystem(LocalFileSystem, FsError, readRoot) {
  return class TenantFileSystem extends LocalFileSystem {
    static inject = ['sandboxPolicy']

    get sandboxMode() { return this.ctx.sandboxPolicy.defaultMode }

    async resolve(path, options) {
      const target = await super.resolve(path, options)
      if (!containsTarget(readRoot, target)) throw new FsError('Path is outside the tenant read root', 'FS_SANDBOX_DENIED')
      return target
    }

    async lstat(path, options, signal) {
      const target = await this.resolve(path, { ...options, signal })
      return super.lstat(target.displayPath, undefined, signal)
    }

    async stat(target, signal) { return super.stat(await this.resolve(target.displayPath, { signal }), signal) }
    async readText(target, signal) { return super.readText(await this.resolve(target.displayPath, { signal }), signal) }
    async streamText(target, signal) { return super.streamText(await this.resolve(target.displayPath, { signal }), signal) }
    async readBytes(target, signal, max) { return super.readBytes(await this.resolve(target.displayPath, { signal }), signal, max) }
    async readByteRange(target, range, signal) {
      return super.readByteRange(await this.resolve(target.displayPath, { signal }), range, signal)
    }
    async listDir(target, signal) {
      const entries = await super.listDir(await this.resolve(target.displayPath, { signal }), signal)
      return entries.filter(entry => containsTarget(readRoot, entry.target))
    }

    async writeTarget(target, signal, policy) {
      if ((policy ?? this.ctx.sandboxPolicy.resolve()).mode !== 'workspace-write') {
        throw new FsError('Workspace writes require workspace-write permission', 'FS_SANDBOX_DENIED')
      }
      const resolved = await this.resolve(target.displayPath, { signal })
      if (!containsTarget(this.config.cwd, resolved)) {
        throw new FsError('Path is outside the writable tenant workspace', 'FS_SANDBOX_DENIED')
      }
      return resolved
    }

    async writeText(target, content, expected, signal, policy) {
      return super.writeText(await this.writeTarget(target, signal, policy), content, expected, signal)
    }
    async editText(target, edit, expected, signal, policy) {
      return super.editText(await this.writeTarget(target, signal, policy), edit, expected, signal)
    }
  }
}

export function apply(ctx, { readRoot, ...config }) {
  return ctx.plugin(fileSystem(ctx.multiuserHost.fsLocal.LocalFileSystem, ctx.multiuserHost.fs.FsError, readRoot), config)
}
