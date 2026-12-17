/** Reuse the native instruction loader with tenant-only discovery roots. */

export const inject = ['fs', 'sessionProjections', 'workingDirectory', 'multiuserHost']

export function apply(ctx, config) {
  const { FsError } = ctx.multiuserHost.fs
  const fs = {
    async resolve(path, options) {
      try {
        return await ctx.fs.resolve(path, options)
      } catch (error) {
        if (error?.code === 'FS_SANDBOX_DENIED') throw new FsError('Instruction file is outside this workspace', 'FS_NOT_FOUND')
        throw error
      }
    },
    stat: (target, signal) => ctx.fs.stat(target, signal),
    streamText: (target, signal) => ctx.fs.streamText(target, signal),
  }
  const scoped = ctx.extend({ get(name) { return name === 'fs' ? fs : ctx.get(name) } })
  ctx.multiuserHost.instructions.apply(scoped, config)
}
