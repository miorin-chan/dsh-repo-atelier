import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ancestorDirs, browseRows, changedDirCounts, changeMarks, EMPTY_BROWSE, mapLine, parentDir, revealPath, sanitizeBrowse,
} from '../lib/client/detail/browse.js'

const hunk = (oldStart: number, newStart: number, lines: string[]) => ({ oldStart, newStart, lines })

test('sanitizeBrowse keeps repository-relative paths and a positive anchor line', () => {
  assert.deepEqual(sanitizeBrowse({
    dirs: ['src/', 'src/', 'src/lib/', '../up/', '/abs/', 'no-slash', 7],
    files: ['src/a.ts', 'src/', 'a/../b', ''],
    cursor: 'src/lib/',
    anchor: { path: 'src/a.ts', line: 12, node: 'abc', parent: 'def' },
  }), {
    dirs: ['src/', 'src/lib/'],
    files: ['src/a.ts'],
    cursor: 'src/lib/',
    anchor: { path: 'src/a.ts', line: 12, node: 'abc', parent: 'def' },
  })
  // Rejected: a line below one, a directory anchor, and a stored value of the wrong shape.
  assert.equal(sanitizeBrowse({ anchor: { path: 'a.ts', line: 0 } }).anchor, null)
  assert.equal(sanitizeBrowse({ anchor: { path: 'src/', line: 3 } }).anchor, null)
  assert.equal(sanitizeBrowse({ cursor: '../x' }).cursor, null)
  assert.deepEqual(sanitizeBrowse([]), EMPTY_BROWSE)
  assert.deepEqual(sanitizeBrowse({ dirs: Array.from({ length: 600 }, (_, at) => `d${at}/`) }).dirs.length, 500)
})

test('paths name their parents, and revealing one opens every directory above it', () => {
  assert.deepEqual(ancestorDirs('a/b/c.ts'), ['a/', 'a/b/'])
  assert.deepEqual(ancestorDirs('a/b/'), ['a/'])
  assert.deepEqual(ancestorDirs('top.ts'), [])
  assert.equal(parentDir('a/b/c.ts'), 'a/b/')
  assert.equal(parentDir('a/b/'), 'a/')
  assert.equal(parentDir('top.ts'), '')
  assert.deepEqual(revealPath({ ...EMPTY_BROWSE, dirs: ['a/'] }, 'a/b/c.ts', true),
    { dirs: ['a/', 'a/b/'], files: ['a/b/c.ts'], cursor: 'a/b/c.ts', anchor: null })
  assert.deepEqual(revealPath(EMPTY_BROWSE, 'a/b/', false), { dirs: ['a/', 'a/b/'], files: [], cursor: 'a/b/', anchor: null })
})

test('changeMarks marks added and rewritten lines, and where a pure deletion was', () => {
  const marks = changeMarks([
    hunk(1, 1, [' a', '-b', '+B', ' c', '-d', ' e']),
    hunk(20, 19, [' x', '+y', ' z', '-w']),
  ])
  assert.deepEqual([...marks.changed], [2, 20])
  // A rewrite marks only its new line; a deletion marks the line now below it, or the end.
  assert.deepEqual([...marks.deletedBefore], [4, 22])
  assert.deepEqual(changeMarks([hunk(0, 1, ['+one', '+two'])]), { changed: new Set([1, 2]), deletedBefore: new Set() })
})

test('mapLine carries a line across one comparison in either direction', () => {
  const hunks = [
    hunk(3, 3, [' c', '-d', '-e', '+D', ' f']),
    hunk(10, 9, [' j', '+k', '+l', ' m']),
  ]
  // Before any hunk, unchanged context, and after each hunk's net change.
  assert.equal(mapLine(hunks, 1, true), 1)
  assert.equal(mapLine(hunks, 3, true), 3)
  assert.equal(mapLine(hunks, 6, true), 5)
  assert.equal(mapLine(hunks, 8, true), 7)
  assert.equal(mapLine(hunks, 11, true), 12)
  assert.equal(mapLine(hunks, 40, true), 41)
  // A removed line lands where the other side's run begins.
  assert.equal(mapLine(hunks, 4, true), 4)
  assert.equal(mapLine(hunks, 5, true), 4)
  // Backward: an added line lands where the old side's run begins.
  assert.equal(mapLine(hunks, 4, false), 4)
  assert.equal(mapLine(hunks, 10, false), 11)
  assert.equal(mapLine(hunks, 11, false), 11)
  assert.equal(mapLine(hunks, 12, false), 11)
  assert.equal(mapLine(hunks, 41, false), 40)
  // A hunk with no old lines follows the line it names.
  assert.equal(mapLine([hunk(5, 6, ['+x', '+y'])], 6, true), 8)
  assert.equal(mapLine([hunk(5, 6, ['+x', '+y'])], 5, true), 5)
  // Rejected: nothing maps below the first line.
  assert.equal(mapLine([hunk(1, 1, ['-a', '-b', ' c'])], 1, true), 1)
})

test('changedDirCounts counts changed files below each directory, not deletions', () => {
  const counts = changedDirCounts([
    { path: 'src/a.ts', status: 'M' },
    { path: 'src/lib/b.ts', status: 'A' },
    { path: 'src/gone.ts', status: 'D' },
    { path: 'notes/', status: '?', untracked: true, directory: true },
  ])
  assert.deepEqual([...counts], [['src/', 2], ['src/lib/', 1]])
})

test('browseRows draws loaded directories, keeps missing paths where they sort, and asks for open listings', () => {
  const listings = new Map([
    ['', { status: 'ready' as const, listing: {
      kind: 'dir' as const, path: '', total: 4, truncated: true,
      entries: [
        { name: 'pkg/only', path: 'pkg/only/', type: 'dir' as const },
        { name: 'src', path: 'src/', type: 'dir' as const },
        { name: 'README.md', path: 'README.md', type: 'file' as const },
      ],
    } }],
    ['src/', { status: 'ready' as const, listing: {
      kind: 'dir' as const, path: 'src/', total: 1, truncated: false,
      entries: [{ name: 'a.ts', path: 'src/a.ts', type: 'file' as const }],
    } }],
  ])
  const { rows, needed } = browseRows({
    listings,
    dirs: new Set(['src/', 'pkg/only/', 'old/']),
    files: new Set(['src/a.ts', 'src/gone.ts', 'old/x.ts']),
    kept: ['src/a.ts', 'src/gone.ts', 'old/x.ts'],
    changes: new Map([['src/a.ts', { path: 'src/a.ts', status: 'M' }]]),
    counts: new Map([['src/', 1]]),
  })
  assert.deepEqual(rows.map(row => [row.kind, row.path, row.depth, 'missing' in row ? row.missing : null]), [
    ['dir', 'old/', 0, true],
    ['file', 'old/x.ts', 1, true],
    ['dir', 'pkg/only/', 0, false],
    ['loading', 'pkg/only/', 1, null],
    ['dir', 'src/', 0, false],
    ['file', 'src/a.ts', 1, false],
    ['file', 'src/gone.ts', 1, true],
    ['file', 'README.md', 0, false],
    ['more', '', 0, null],
  ])
  assert.deepEqual(needed, ['pkg/only/'])
  const open = rows.find(row => row.path === 'src/a.ts')
  assert.equal(open?.kind === 'file' && open.expanded, true)
  assert.equal(open?.kind === 'file' && open.change?.status, 'M')
  // A missing file is drawn closed and without the node's change.
  const gone = rows.find(row => row.path === 'src/gone.ts')
  assert.equal(gone?.kind === 'file' && gone.expanded, false)
  assert.equal(rows.find(row => row.path === 'src/')?.kind === 'dir' && (rows.find(row => row.path === 'src/') as { changed: number }).changed, 1)
  assert.equal((rows.at(-1) as { hidden: number }).hidden, 1)

  // A root that failed to load draws one error row and asks for nothing.
  assert.deepEqual(browseRows({ listings: new Map([['', { status: 'error' }]]), dirs: new Set(), files: new Set(), kept: [], changes: new Map(), counts: new Map() }),
    { rows: [{ kind: 'error', key: 'tree-error|', path: '', depth: 0 }], needed: [] })
})
