/**
 * Build this plugin's Host and Client artifacts from TypeScript sources.
 *
 *   src/host/index.ts          → index.js              ESM for the Host process
 *   src/client/index.tsx       → client.js             minified classic script for the Web module loader
 *   src/client/panel-chunk.tsx → client.panel.js       the panel and the workbench, run when first shown
 *   src/lib/<path>.ts          → lib/<path>.js         private Host runtime modules
 *   src/client/<path>.ts       → lib/client/<path>.js  Node-loadable mirror of the Client's pure modules
 *
 * DSH loads one classic script per plugin at startup; its module loader runs the
 * wrapper factory lazily and provides `react` and the seeded platform modules
 * from the shell's frozen table. Everything else is inlined, so the Client
 * artifacts are self-contained apart from those externals.
 *
 * Every page parses the whole of every plugin's `client.js`, so that file is
 * minified and leaves the large views to `client.panel.js` (`client-panel.mts`).
 * Each file has a source map beside it, which DSH serves only when DevTools asks.
 *
 * The build emits the private Host modules under `lib/` so `index.js` and
 * `test/` can import them directly.
 * The same reason applies to the Client's pure modules: `test/` imports their
 * behavior directly, and the bundled `client.js` cannot expose module internals,
 * so each one is emitted as an ES module under `lib/client/`.
 *
 * Stylesheets are inlined as text through esbuild's `text` loader, which is why
 * the Client build sets that loader and the source declares the module type.
 *
 * Usage:
 *   npm run build                    compile the tools and write every artifact
 *   node scripts/build.mjs --check   fail when an artifact is stale
 *
 * The `prepare` script builds the local artifacts during dependency installation
 * and packaging. Use `--check` to compare existing artifacts with the sources.
 */

import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BuildOptions, OutputFile, Plugin } from 'esbuild'
import { buildClient } from './client-panel.mjs'

const require = createRequire(import.meta.url)
const { build }: typeof import('esbuild') = require('esbuild')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CHECK = process.argv.includes('--check')
const pkg: { name: string } = JSON.parse(await readFile(resolve(ROOT, 'package.json'), 'utf8'))

/** Packages the Web shell seeds into its module table; every other import is bundled. */
const CLIENT_EXTERNAL = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/*',
]

const HOST_EXTERNAL = ['node:*']

/** Source and output directories for private Host modules. */
const MODULES = { source: 'src/lib', output: 'lib' }

/**
 * The private Host module that re-exports Repo Atelier's core and engine. It is
 * bundled with the package inlined, so every other Host module imports one
 * shared engine instance from `lib/repo-atelier.js`.
 */
const ENGINE_BRIDGE = 'repo-atelier.ts'

/** Client source and output directories for the Node-loadable test mirror. */
const CLIENT_MODULES = { source: 'src/client', output: 'lib/client' }

/** Rewrite `../lib/<name>.js` from `src/host` to `./lib/<name>.js` in the generated `index.js`. */
const HOST_MODULE_IMPORT = /^\.\.\/lib\/(.+\.js)$/

/** Keep `src/host`'s private-module imports pointing at the generated `lib/` artifacts. */
const hostModules: Plugin = {
  name: 'host-modules',
  setup(context) {
    context.onResolve({ filter: HOST_MODULE_IMPORT }, (args) => ({
      path: args.path.replace(HOST_MODULE_IMPORT, `./${MODULES.output}/$1`),
      external: true,
    }))
  },
}

/** The first existing entry among `candidates`, resolved from the package root. */
function entryOf(candidates: string[]): string | undefined {
  return candidates.map((name) => resolve(ROOT, name)).find((path) => existsSync(path))
}

/** Every `.ts` source under `dir`, as `/`-joined paths relative to it, sorted. */
async function sourcesOf(dir: string): Promise<string[]> {
  const found: string[] = []
  async function walk(prefix: string): Promise<void> {
    const entries = await readdir(resolve(dir, prefix), { withFileTypes: true })
    for (const entry of entries) {
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) {
        await walk(path)
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
        found.push(path)
      }
    }
  }
  await walk('')
  return found.sort()
}

/** Every `.js` artifact under `dir`, as `/`-joined paths relative to it, sorted. */
async function artifactsOf(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
}

interface Artifact {
  file: string
  content: string
}

/** esbuild's outputs, named relative to the package root. */
function artifactsFrom(files: readonly OutputFile[]): Artifact[] {
  return files.map(({ path, text }) => ({ file: relative(ROOT, path).split(sep).join('/'), content: text }))
}

/** Bundle `entry` into `file`. */
async function bundle(entry: string, file: string, options: BuildOptions): Promise<Artifact[]> {
  const { outputFiles } = await build({
    entryPoints: [entry],
    outfile: resolve(ROOT, file),
    bundle: true,
    jsx: 'automatic',
    legalComments: 'none',
    logLevel: 'warning',
    ...options,
    write: false,
  })
  return artifactsFrom(outputFiles)
}

/**
 * Compile one module on its own, leaving every import specifier untouched.
 * A private module keeps its `./sibling.js` imports because the emitted tree
 * mirrors the source tree, and the artifact runs from `lib/`.
 */
async function compileModule(entry: string, options: BuildOptions, banner: string): Promise<string> {
  const result = await build({
    entryPoints: [entry],
    bundle: false,
    banner: { js: banner },
    legalComments: 'none',
    logLevel: 'warning',
    ...options,
    write: false,
  })
  return result.outputFiles[0].text
}

const targets: Artifact[] = []

const hostEntry = entryOf(['src/host/index.ts'])
if (hostEntry !== undefined) {
  const banner = `/** ${pkg.name} host half. Generated by scripts/build.mjs from src/host/; do not edit by hand. */`
  targets.push(...await bundle(hostEntry, 'index.js', {
    format: 'esm',
    platform: 'node',
    external: HOST_EXTERNAL,
    plugins: [hostModules],
    banner: { js: banner },
  }))
}

const clientEntry = entryOf(['src/client/index.tsx', 'src/client/index.ts'])
if (clientEntry !== undefined) {
  targets.push(...artifactsFrom(await buildClient(build, {
    id: pkg.name,
    entry: clientEntry,
    panel: resolve(ROOT, 'src/client/panel-chunk.tsx'),
    outfile: resolve(ROOT, 'client.js'),
  }, { target: 'es2020', external: CLIENT_EXTERNAL, loader: { '.css': 'text' } })))
}

const moduleDir = resolve(ROOT, MODULES.source)
if (existsSync(moduleDir)) {
  for (const path of await sourcesOf(moduleDir)) {
    const file = `${MODULES.output}/${path.replace(/\.ts$/, '.js')}`
    const options: BuildOptions = { format: 'esm', platform: 'node', target: 'es2022' }
    if (path === ENGINE_BRIDGE) {
      const banner = `/** ${pkg.name} bundled @miorin/repo-atelier host runtime. Generated by scripts/build.mjs; do not edit by hand. */`
      targets.push(...await bundle(resolve(moduleDir, path), file, { ...options, external: HOST_EXTERNAL, banner: { js: banner } }))
    } else {
      const banner = `/** ${pkg.name} host runtime module. Generated by scripts/build.mjs from ${MODULES.source}/; do not edit by hand. */`
      targets.push({ file, content: await compileModule(resolve(moduleDir, path), options, banner) })
    }
  }
}

const clientModuleDir = resolve(ROOT, CLIENT_MODULES.source)
if (existsSync(clientModuleDir)) {
  for (const path of await sourcesOf(clientModuleDir)) {
    const banner = `/** ${pkg.name} Client module for Node tests. Generated by scripts/build.mjs from ${CLIENT_MODULES.source}/; do not edit by hand. */`
    const file = `${CLIENT_MODULES.output}/${path.replace(/\.ts$/, '.js')}`
    const options: BuildOptions = { format: 'esm', platform: 'neutral', target: 'es2020' }
    // Inline the TypeScript catalog so the packaged workbench mirror loads without the linked devDependency.
    if (path === 'workbench.ts') {
      targets.push(...await bundle(resolve(clientModuleDir, path), file, { ...options, banner: { js: banner } }))
    } else {
      targets.push({ file, content: await compileModule(resolve(clientModuleDir, path), options, banner) })
    }
  }
}

if (targets.length === 0) {
  console.error('no Host or Client entry under src/; nothing to build')
  process.exitCode = 1
}

let stale = false
// A module removed from the sources leaves its artifact behind; `lib/` ships in
// the package, so a leftover file must not survive a build.
const expectedLib = new Set(targets.map(({ file }) => file).filter(file => file.startsWith(`${MODULES.output}/`)))
const existingLib = existsSync(resolve(ROOT, MODULES.output)) ? await artifactsOf(resolve(ROOT, MODULES.output)) : []
for (const file of existingLib.map(path => `${MODULES.output}/${path}`).filter(file => !expectedLib.has(file))) {
  if (CHECK) {
    console.error(`${file} is stale; run \`npm run build\`.`)
    stale = true
  } else {
    await rm(resolve(ROOT, file), { force: true })
    console.log(`removed stale ${file}`)
  }
}
for (const { file, content } of targets) {
  const output = resolve(ROOT, file)
  if (CHECK) {
    const current = existsSync(output) ? await readFile(output, 'utf8') : ''
    if (current !== content) {
      console.error(`${file} is stale; run \`npm run build\`.`)
      stale = true
    } else {
      console.log(`${file} is up to date.`)
    }
  } else {
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, content)
    console.log(`wrote ${file} (${(Buffer.byteLength(content) / 1024).toFixed(1)} KiB)`)
  }
}
if (stale) process.exitCode = 1
