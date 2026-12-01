import { createRequire } from 'node:module'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'

import { fileURLToPath } from 'node:url'
const source = new URL('../src/client/', import.meta.url)
const output = new URL('../src/browser/', import.meta.url)
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const require = process.env.DSH_MULTIUSER_BUILD_TOOL
  ? createRequire(resolve(process.env.DSH_MULTIUSER_BUILD_TOOL))
  : createRequire(import.meta.url)
const { build } = require('esbuild')
const result = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: [fileURLToPath(new URL('index.ts', source))],
  outdir: 'client-bundle', format: 'cjs', platform: 'browser', bundle: true, write: false,
  target: 'es2022', jsx: 'automatic', loader: { '.module.css': 'local-css' },
  external: ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/dsh-client-store', '@deepseek-ai/dsh-client-ui-primitives'],
  plugins: [{
    name: 'inline-client-assets',
    setup(builder) {
      builder.onResolve({ filter: /\?dataurl$/ }, args => ({
        path: join(dirname(args.importer), args.path.slice(0, -8)), namespace: 'dataurl',
      }))
      builder.onLoad({ filter: /.*/, namespace: 'dataurl' }, async args => {
        const mime = { '.svg': 'image/svg+xml', '.webp': 'image/webp' }[extname(args.path)]
        if (!mime) throw Error('unsupported UI asset extension')
        const encoded = (await readFile(args.path)).toString('base64')
        return { contents: 'export default ' + JSON.stringify('data:' + mime + ';base64,' + encoded) }
      })
    },
  }],
})
const script = result.outputFiles.find(file => extname(file.path) === '.js')
const style = result.outputFiles.find(file => extname(file.path) === '.css')
if (!script || !style) throw Error('login UI is missing its script or style')
await mkdir(output, { recursive: true })
await writeFile(new URL('client.js', output),
  'window.__ModuleLoader__.load({ id: ' + JSON.stringify(manifest.name) + ', factory: (require) => {\n'
  + 'const module = { exports: {} }; const exports = module.exports;\n'
  + 'var style = document.getElementById("dsh-multiuser-style");\n'
  + 'if (!style) { style = document.createElement("style"); style.id = "dsh-multiuser-style";'
  + ' style.textContent = ' + JSON.stringify(style.text) + '; document.head.appendChild(style); }\n'
  + script.text + '\nreturn module.exports;\n} });\n',
)
