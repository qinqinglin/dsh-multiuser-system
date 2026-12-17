/** Discover workspace skills on demand through the tenant filesystem. */

import { isAbsolute, relative } from 'node:path'

function visibleLocation(skill, cwd) {
  if (!skill || skill.resourceBase?.kind !== 'directory') return skill
  const { path, ...visible } = skill
  const local = cwd && relative(cwd, skill.resourceBase.path)
  if (skill.source === 'bundled' || local === undefined || isAbsolute(local)) {
    return { ...visible, resourceBase: { kind: 'opaque', description: 'Bundled skill: ' + skill.name } }
  }
  const directory = local || '.'
  return { ...visible, resourceBase: { kind: 'directory', path: directory } }
}

export const inject = ['skills', 'fs', 'multiuserHost']

export function apply(ctx, config) {
  const { FileSystemSkillProvider } = ctx.multiuserHost.skills
  let provider
  ctx.skills.registerProvider(control => {
    provider = new FileSystemSkillProvider(ctx, control, { ...config, includeDefaultRoots: false, watch: false })
    return {
      name: provider.name,
      async list(options) {
        const result = await provider.list(options)
        const candidates = Array.isArray(result) ? result : result.candidates
        return { candidates: candidates.map(item => visibleLocation(item, options.cwd)), complete: false }
      },
      get: async (candidate, options) => visibleLocation(await provider.get(candidate, options), options.cwd),
    }
  })
  ctx.effect(() => () => provider.dispose())
}
