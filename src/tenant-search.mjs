/** Search only files reached through the tenant filesystem service. */

import { basename, relative, sep } from 'node:path'

export const inject = ['tools', 'fs', 'workingDirectory', 'multiuserHost', 'ptcRuntime']
const excluded = new Set(['.git', '.svn', '.hg', '.bzr', '.jj', '.sl'])
const maxFileBytes = 256 * 1024

function globPattern(pattern) {
  let expression = '^'
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]
    if (char === '*' && pattern[i + 1] === '*') {
      i++
      if (pattern[i + 1] === '/') { i++; expression += '(?:.*/)?' }
      else expression += '.*'
    } else if (char === '*') expression += '[^/]*'
    else if (char === '?') expression += '[^/]'
    else expression += char.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&')
  }
  return expression + '$'
}

export function apply(ctx, config) {
  const { defineTool } = ctx.multiuserHost.tools

  async function search(args, exec, content) {
    if (!args.pattern.length || args.pattern.length > 256 || (args.include?.length ?? 0) > 256) throw new Error('Search patterns must contain 1–256 characters')
    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const start = await ctx.fs.resolve(args.path ?? '.', { cwd, signal: exec.signal })
    const info = await ctx.fs.stat(start, exec.signal)
    if (!info) throw new Error('Search path does not exist')
    if (relative(cwd, start.displayPath).split(sep).some(name => excluded.has(name))) throw new Error('Version-control metadata is excluded from search')
    const stack = [{ target: start, name: basename(start.displayPath), type: info.type, size: info.size }]
    const seen = new Set()
    let visited = 0
    let skipped = false

    async function next() {
      while (stack.length && visited < config.maxEntries) {
        exec.signal.throwIfAborted()
        const entry = stack.pop()
        visited++
        if (seen.has(entry.target.targetKey) || excluded.has(entry.name)) continue
        seen.add(entry.target.targetKey)
        if (entry.type === 'directory') {
          const children = await ctx.fs.listDir(entry.target, exec.signal)
          if (children.length + stack.length > config.maxEntries) skipped = true
          stack.push(...children.slice(0, config.maxEntries - stack.length).reverse())
          continue
        }
        if (entry.type !== 'file') continue
        const path = relative(cwd, entry.target.displayPath).split(sep).join('/')
        if (!content) return { path, text: '' }
        if ((entry.size ?? 0) > maxFileBytes) { skipped = true; continue }
        const bytes = await ctx.fs.readBytes(entry.target, exec.signal, maxFileBytes + 1)
        if (bytes.length > maxFileBytes || bytes.includes(0)) { skipped = true; continue }
        return { path, text: new TextDecoder().decode(bytes) }
      }
      return { end: true, skipped: skipped || stack.length > 0 }
    }

    const pattern = content ? args.pattern : globPattern(args.pattern)
    const includePattern = args.include ? globPattern(args.include) : null
    const results = await ctx.ptcRuntime.run(ctx.ptcRuntime.resolve({
      cwd, signal: exec.signal, timeoutMs: config.timeoutMs,
      bindings: [{ global: 'scan', functions: { next } }],
      program: `
        const pattern = new RegExp(${JSON.stringify(pattern)}, 'u');
        const include = ${includePattern === null ? 'null' : `new RegExp(${JSON.stringify(includePattern)}, 'u')`};
        const results = [];
        const isGrep = ${content};
        for (let file = 0; file < ${config.maxFiles}; file++) {
          const row = await scan.next();
          if (row.end) return { matches: results, incomplete: row.skipped };
          const name = row.path.split('/').at(-1);
          if (include && !include.test(row.path) && !include.test(name)) continue;
          if (!isGrep) {
            if (pattern.test(row.path) || pattern.test(name)) results.push(row.path);
          } else {
            const lines = row.text.split(/\\r?\\n/);
            for (let line = 0; line < lines.length; line++) {
              if (!pattern.test(lines[line])) continue;
              results.push(row.path + ':' + (line + 1) + ': ' + lines[line].slice(0, 240));
              if (results.length >= ${config.maxResults}) return { matches: results, incomplete: true };
            }
          }
          if (results.length >= ${config.maxResults}) return { matches: results, incomplete: true };
        }
        return { matches: results, incomplete: true };`,
    }))
    if (results.error) throw new Error(`Workspace search ${results.error.kind}: ${results.error.message}`)
    return results.value
  }

  for (const name of ['glob', 'grep']) {
    const content = name === 'grep'
    ctx.tools.register(defineTool({
      name, description: content ? 'Search text in workspace files with a regular expression.' : 'Find workspace files by path or basename with *, ? and ** patterns.',
      parameters: {
        pattern: { type: 'string', required: true }, path: { type: 'string', description: 'Path inside the workspace; defaults to the working directory.' },
        ...content ? { include: { type: 'string', description: 'Optional file glob such as *.ts.' } } : {},
      },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: {
          matches: { type: 'array', items: { type: 'string' }, required: true }, incomplete: { type: 'boolean', required: true },
        } },
        render: (_args, value) => [{ type: 'text', text: (value.matches.join('\n') || 'No matches.') + (value.incomplete ? '\nSearch limit reached or large/binary files skipped. Narrow the path or pattern.' : '') }],
      },
      isConcurrencySafe: () => true,
      execute: (args, exec) => search(args, exec, content),
    }))
  }
}
