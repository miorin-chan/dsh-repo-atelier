/**
 * Git's file trees for the file view: one directory's children and a search
 * over every path, at a commit, at a stash, or in a working tree.
 *
 * A commit reads its tree object with `ls-tree`, whose path arguments list
 * several directories' children in one call, so folding a directory chain
 * costs one command per level rather than one per directory. A stash joins
 * the working-tree commit it saved with the commit of its untracked files.
 * A working tree is the checkout as the editor sees it: entries are inspected
 * with `lstat` so a symbolic link is never followed, `.git` stays hidden, and
 * ignored entries drop out unless they hold tracked files.
 */

import { join } from 'node:path'

import type { Context } from '@deepseek-ai/cordis'

import { containPath } from './contain.js'
import { outputTooLarge, VcsError } from './errors.js'
import type { GitRunner } from './git.js'
import { literalPathspec } from './paths.js'
import { requireCommit } from './ref-utils.js'
import { requireStash } from './stash.js'
import {
  finishListing, foldChains, SEARCH_SCAN_MAX, searchPaths, shownEntries,
} from './tree.js'
import type { TreeEntry, TreeListing, TreeSearchAnswer, TreeTarget } from './tree.js'

const TREE_MODE = '040000'
const GITLINK_MODE = '160000'
const SYMLINK_MODE = '120000'
const EXECUTABLE_MODE = '100755'

/** Output one folding round may read; a larger level stops folding, not the listing. */
const LEVEL_MAX_BYTES = 1024 * 1024

/** Output a search may read: every scanned path with room for long names. */
const SEARCH_MAX_BYTES = SEARCH_SCAN_MAX * 256

/** Directories inspected at once in a working tree. */
const FS_CONCURRENCY = 32

/** Whether a path names Git metadata, which a working-tree listing never shows. */
function isGitMetadata(path: string): boolean {
  return path.split('/').some(part => part.toLowerCase() === '.git')
}

/** The trees a revision scope reads, the first winning on a shared path. */
async function revisionTrees(git: GitRunner, root: string, target: TreeTarget, signal: AbortSignal): Promise<string[]> {
  if (target.scope === 'commit') return [await requireCommit(git, root, target.rev, signal, 'rev')]
  const stash = await requireStash(git, root, target.rev, signal)
  return stash.untracked === null ? [stash.sha] : [stash.sha, stash.untracked]
}

/** One `ls-tree -l` record as an entry; the path is repository-relative. */
function parseTreeRecord(record: string): TreeEntry | undefined {
  const tab = record.indexOf('\t')
  if (tab < 0) return undefined
  const [mode, , oid, size] = record.slice(0, tab).split(/\s+/u)
  const path = record.slice(tab + 1)
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (mode === TREE_MODE) return { name, path: `${path}/`, type: 'dir' }
  if (mode === GITLINK_MODE) return { name, path, type: 'submodule', commit: oid }
  const bytes = Number(size)
  const sized = Number.isSafeInteger(bytes) ? { size: bytes } : {}
  if (mode === SYMLINK_MODE) return { name, path, type: 'symlink', ...sized }
  return { name, path, type: 'file', ...mode === EXECUTABLE_MODE ? { executable: true as const } : {}, ...sized }
}

/** The parent directory of an entry, with its trailing slash; the root is the empty string. */
function parentOf(entry: TreeEntry): string {
  const path = entry.type === 'dir' ? entry.path.slice(0, -1) : entry.path
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash + 1)
}

/**
 * The direct children of several directories of a set of trees, by parent.
 * The root lists with no path; a directory lists with its trailing slash.
 */
async function readTreeLevels(
  git: GitRunner, root: string, trees: readonly string[], dirs: readonly string[], signal: AbortSignal, maxBytes?: number,
): Promise<Map<string, TreeEntry[]> | null> {
  const byParent = new Map<string, Map<string, TreeEntry>>(dirs.map(dir => [dir, new Map()]))
  for (const tree of trees) {
    const paths = dirs.filter(dir => dir !== '').map(literalPathspec)
    const args = ['ls-tree', '-z', '-l', tree, ...paths.length === 0 ? [] : ['--', ...paths]]
    const listed = await git.run(args, { cwd: root, signal, maxBytes })
    if (listed.lossy) {
      if (maxBytes !== undefined) return null
      throw outputTooLarge()
    }
    if (listed.exitCode !== 0) throw new VcsError('internal', 'The tree could not be read.')
    for (const record of listed.stdout.split('\0')) {
      const entry = parseTreeRecord(record)
      if (entry === undefined) continue
      const children = byParent.get(parentOf(entry))
      if (children !== undefined && !children.has(entry.path)) children.set(entry.path, entry)
    }
  }
  return new Map([...byParent].map(([dir, children]) => [dir, [...children.values()]]))
}

/** One directory of a commit or stash. */
async function revisionListing(git: GitRunner, root: string, target: TreeTarget, signal: AbortSignal): Promise<TreeListing> {
  const trees = await revisionTrees(git, root, target, signal)
  const levels = await readTreeLevels(git, root, trees, [target.path], signal)
  const entries = levels?.get(target.path) ?? []
  // A tree never records an empty directory, so no children means no directory.
  if (entries.length === 0 && target.path !== '') return { kind: 'missing', path: target.path }
  const folded = await foldChains(shownEntries(entries), dirs => (
    readTreeLevels(git, root, trees, dirs, signal, LEVEL_MAX_BYTES)
  ))
  return finishListing(target.path.slice(0, -1), folded, entries.length)
}

/** Run `work` over `items` with a fixed number in flight. */
async function mapLimited<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const lane = async () => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await work(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
  return results
}

/** The children of one working-tree directory, unfiltered; undefined when it is not a directory. */
async function readDirectory(
  ctx: Context, root: string, dir: string, signal: AbortSignal,
): Promise<{ entries: TreeEntry[], nested: boolean } | undefined> {
  const rel = dir.slice(0, -1)
  const target = await (rel === '' ? ctx.fs.resolve(root, { signal }) : containPath(ctx, root, rel, signal)).catch(() => undefined)
  if (target === undefined) return undefined
  const info = await ctx.fs.stat(target, signal).catch(() => undefined)
  if (info?.type !== 'directory') return undefined
  const names = await ctx.fs.listDir(target, signal).then(list => list.map(entry => entry.name)).catch(() => undefined)
  if (names === undefined) return undefined
  const base = ctx.fs.processPath(target)
  const entries = await mapLimited(names.filter(name => name.toLowerCase() !== '.git'), FS_CONCURRENCY, async name => {
    const path = `${dir}${name}`
    const stat = await ctx.fs.lstat(join(base, name), undefined, signal).catch(() => undefined)
    if (stat?.type === 'directory') return { name, path: `${path}/`, type: 'dir' } satisfies TreeEntry
    if (stat?.type === 'symlink') return { name, path, type: 'symlink' } satisfies TreeEntry
    if (stat?.type === 'file') return { name, path, type: 'file', ...stat.size === undefined ? {} : { size: stat.size } } satisfies TreeEntry
    return undefined
  })
  return {
    entries: entries.filter(entry => entry !== undefined),
    nested: names.some(name => name.toLowerCase() === '.git'),
  }
}

/**
 * Drop ignored entries. `check-ignore` never reports a tracked file, but it
 * does report a directory whose pattern matches even when files below it are
 * tracked, so an ignored directory stays when the index holds anything in it.
 */
async function visibleEntries(git: GitRunner, root: string, entries: readonly TreeEntry[], signal: AbortSignal): Promise<TreeEntry[]> {
  if (entries.length === 0) return []
  const checked = await git.run(['check-ignore', '-z', '--stdin'], {
    cwd: root,
    signal,
    stdin: `${entries.map(entry => entry.type === 'dir' ? entry.path.slice(0, -1) : entry.path).join('\0')}\0`,
  })
  if (checked.lossy) throw outputTooLarge()
  if (checked.exitCode !== 0 && checked.exitCode !== 1) throw new VcsError('internal', 'Ignored paths could not be checked.')
  const ignored = new Set(checked.stdout.split('\0').filter(path => path !== ''))
  const ignoredDirs = entries.filter(entry => entry.type === 'dir' && ignored.has(entry.path.slice(0, -1)))
  let tracked = new Set<string>()
  if (ignoredDirs.length > 0) {
    const listed = await git.run(['ls-files', '-z', '--cached', '--', ...ignoredDirs.map(entry => literalPathspec(entry.path))], {
      cwd: root, signal, maxBytes: LEVEL_MAX_BYTES,
    })
    // Too many tracked files to list still means the directory holds some.
    tracked = listed.lossy
      ? new Set(ignoredDirs.map(entry => entry.path))
      : new Set(ignoredDirs.filter(entry => listed.stdout.split('\0').some(path => path.startsWith(entry.path))).map(entry => entry.path))
  }
  return entries.filter(entry => {
    const path = entry.type === 'dir' ? entry.path.slice(0, -1) : entry.path
    return !ignored.has(path) || tracked.has(entry.path)
  })
}

/** One directory of a working tree. */
async function worktreeListing(ctx: Context, git: GitRunner, root: string, dir: string, signal: AbortSignal): Promise<TreeListing> {
  if (isGitMetadata(dir)) return { kind: 'missing', path: dir }
  const read = await readDirectory(ctx, root, dir, signal)
  if (read === undefined) return { kind: 'missing', path: dir }
  const visible = await visibleEntries(git, root, read.entries, signal)
  const entries = shownEntries(visible)
  // A nested repository is an entry of its own, never part of this checkout's tree.
  const dirs = entries.filter(entry => entry.type === 'dir')
  const levels = new Map(await mapLimited(dirs, FS_CONCURRENCY, async entry => [entry.path, await readDirectory(ctx, root, entry.path, signal)] as const))
  const marked = entries.map(entry => (
    entry.type === 'dir' && levels.get(entry.path)?.nested === true
      ? { name: entry.name, path: entry.path.slice(0, -1), type: 'submodule' as const }
      : entry
  ))
  let first = true
  const folded = await foldChains(marked, async paths => {
    const read = first
      ? paths.map(path => [path, levels.get(path)] as const)
      : await mapLimited(paths, FS_CONCURRENCY, async path => [path, await readDirectory(ctx, root, path, signal)] as const)
    first = false
    // Only a directory with one child can fold, so only those children need the ignore check.
    const single = read.filter(([, level]) => level !== undefined && !level.nested && level.entries.length === 1)
    const visible = new Set((await visibleEntries(git, root, single.map(([, level]) => level!.entries[0]), signal)).map(entry => entry.path))
    return new Map(single.map(([path, level]) => [path, level!.entries.filter(entry => visible.has(entry.path))]))
  })
  return finishListing(dir.slice(0, -1), folded, visible.length)
}

/** One directory of a commit, a stash, or a working tree. */
export function gitTree(ctx: Context, git: GitRunner, root: string, target: TreeTarget, signal: AbortSignal): Promise<TreeListing> {
  return target.scope === 'worktree'
    ? worktreeListing(ctx, git, root, target.path, signal)
    : revisionListing(git, root, target, signal)
}

/** NUL-separated records, without the partial last one a capped read may leave. */
function records(output: string, lossy: boolean): string[] {
  const parts = output.split('\0')
  return (lossy ? parts.slice(0, -1) : parts).filter(part => part !== '')
}

/** Every file path of a version, in tree order, and whether the read was cut short. */
async function versionPaths(git: GitRunner, root: string, target: TreeTarget, signal: AbortSignal): Promise<{ paths: string[], cut: boolean }> {
  const read = async (args: string[]) => {
    const listed = await git.run(args, { cwd: root, signal, maxBytes: SEARCH_MAX_BYTES })
    if (listed.exitCode !== 0 && !listed.lossy) throw new VcsError('internal', 'The paths could not be listed.')
    return { paths: records(listed.stdout, listed.lossy), cut: listed.lossy }
  }
  if (target.scope === 'worktree') {
    const [present, deleted] = await Promise.all([
      read(['ls-files', '-z', '--cached', '--others', '--exclude-standard']),
      read(['ls-files', '-z', '--deleted']),
    ])
    const gone = new Set(deleted.paths)
    return { paths: [...new Set(present.paths)].filter(path => !gone.has(path)), cut: present.cut }
  }
  const trees = await revisionTrees(git, root, target, signal)
  const lists = await Promise.all(trees.map(tree => read(['ls-tree', '-r', '-z', '--name-only', tree])))
  return { paths: [...new Set(lists.flatMap(list => list.paths))], cut: lists.some(list => list.cut) }
}

/** Search every path of a commit, a stash, or a working tree. */
export async function gitTreeSearch(git: GitRunner, root: string, target: TreeTarget, query: string, signal: AbortSignal): Promise<TreeSearchAnswer> {
  const { paths, cut } = await versionPaths(git, root, target, signal)
  const answer = searchPaths(paths, query)
  return cut ? { ...answer, truncated: true } : answer
}
