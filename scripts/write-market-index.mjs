import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const tag = process.argv[2]
if (!tag || !/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(tag)) throw Error('Pass a version tag such as v0.1.6')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const commit = git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}')
const pkg = JSON.parse(git('show', commit + ':package.json'))
if (tag !== 'v' + pkg.version || !pkg.dsh?.bundle?.patch) throw Error('Tag does not match the DSH bundle version')
const repository = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
const title = { en: 'DSH Multi-User System', zh: 'DSH 多用户系统' }
const index = {
  format: 1,
  title,
  plugins: [{
    name: pkg.name,
    title,
    description: { en: pkg.description, zh: "面向生产的多用户登录、私有工作区和按租户运行" },
    homepage: pkg.homepage,
    repository: { url: repository },
    metadata: { keywords: pkg.keywords },
    versions: [{
      version: pkg.version,
      publishTimestamp: Number(git('show', '-s', '--format=%ct', commit)),
      source: { type: 'git', url: repository, commit },
      engines: { dsh: pkg.engines.dsh },
    }],
  }],
}
mkdirSync('market', { recursive: true })
writeFileSync('market/index.json', JSON.stringify(index, null, 2) + '\n')
