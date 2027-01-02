
import test, { after } from 'node:test'
import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  accessSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { dirname, join, basename } from 'node:path'
import { tmpdir } from 'node:os'

import { apply, createDshHost, normalizeConfig, parseWorkspaceScopeId, workspaceScopeId } from '../index.js'
import { createHandlers, createTurnTracker } from './.helpers/dsh-host.mts'
import {
  applyGitTestEnv,
  callJson as call,
  createFakeFs,
  createFakeSubprocess,
  git,
  gitRaw,
  initRepo,
  nativeWatchProblem,
  postJson,
  route,
} from './.helpers/host-harness.mts'

// Keep the fixtures independent of the user's global git configuration.
applyGitTestEnv()
const HAS_JJ = (() => {
  try {
    execFileSync('jj', ['--version'], { encoding: 'utf8', env: { ...process.env, JJ_CONFIG: '/dev/null' } })
    return true
  } catch {
    return false
  }
})()

/** Why tests that wait for real file events cannot run here, or `false`. */
const NO_WATCH = await nativeWatchProblem()

// Keep Jujutsu fixtures and the Host's jj commands independent of the user's
// config, and create a fixed identity so signed-commit settings do not apply.
process.env.JJ_CONFIG = '/dev/null'
process.env.JJ_USER = 'Test User'
process.env.JJ_EMAIL = 'test@example.com'

const JJ_ENV = { ...process.env }

/**
 * Run jj during fixture setup and for read-only assertions.
 * @param {string} cwd - working directory.
 * @param {string[]} args - jj arguments.
 * @returns {string} trimmed stdout.
 */
function jj(cwd, args) {
  return execFileSync('jj', args, { cwd, env: JJ_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/**
 * Build the shared fixture: one repository with two commits and a rich working
 * tree, one nested repository, one repository under node_modules, one unborn
 * repository, and one plain directory.
 * @returns {object} the fixture paths and commit ids.
 */
function buildFixture() {
  const scratch = mkdtempSync(join(tmpdir(), 'vcs-panel-'))
  const main = join(scratch, 'main')
  initRepo(main)

  writeFileSync(join(main, '.gitignore'), 'nested/\nnode_modules/\n*.ignored\n')
  writeFileSync(join(main, 'tracked.txt'), 'one\ntwo\n')
  writeFileSync(join(main, 'to-rename.txt'), 'r\n')
  writeFileSync(join(main, 'to-delete.txt'), 'd\n')
  writeFileSync(join(main, 'image.bin'), Buffer.from([0, 1, 2]))
  writeFileSync(join(main, 'untouched.txt'), 'u\n')
  git(main, ['add', '-A'])
  git(main, ['commit', '-qm', 'initial commit'])
  const rootSha = git(main, ['rev-parse', 'HEAD'])

  writeFileSync(join(main, 'tracked.txt'), 'one\ntwo\nthree\n')
  git(main, ['mv', 'to-rename.txt', 'renamed.txt'])
  git(main, ['rm', '-q', 'to-delete.txt'])
  writeFileSync(join(main, 'added.txt'), 'added\n')
  writeFileSync(join(main, 'both.txt'), 'both\n')
  git(main, ['add', '-A'])
  git(main, ['commit', '-qm', 'second commit'])
  const headSha = git(main, ['rev-parse', 'HEAD'])

  const nested = join(main, 'nested')
  initRepo(nested)
  writeFileSync(join(nested, 'nested.txt'), 'nested\n')
  git(nested, ['add', '-A'])
  git(nested, ['commit', '-qm', 'nested commit'])

  const inner = join(main, 'node_modules', 'inner')
  initRepo(inner)
  writeFileSync(join(inner, 'inner.txt'), 'inner\n')
  git(inner, ['add', '-A'])
  git(inner, ['commit', '-qm', 'inner commit'])

  const secret = join(scratch, 'secret')
  mkdirSync(secret)
  writeFileSync(join(secret, 'secret.txt'), 'top secret\n')
  symlinkSync('../secret', join(main, 'leak'))

  writeFileSync(join(main, 'tracked.txt'), 'one\nTWO\nthree\n')
  writeFileSync(join(main, 'both.txt'), 'both\nstaged\n')
  git(main, ['add', 'both.txt'])
  writeFileSync(join(main, 'both.txt'), 'both\nstaged\nworktree\n')
  writeFileSync(join(main, 'staged.txt'), 'staged\n')
  git(main, ['add', 'staged.txt'])
  git(main, ['mv', 'untouched.txt', 'moved.txt'])
  writeFileSync(join(main, 'image.bin'), Buffer.from([9, 9, 0, 9]))

  const untracked = join(main, 'scratch')
  mkdirSync(join(untracked, 'deep'), { recursive: true })
  writeFileSync(join(untracked, 'notes.md'), '# notes\n')
  writeFileSync(join(untracked, 'deep', 'file.txt'), 'deep\n')
  writeFileSync(join(untracked, 'skip.ignored'), 'skip\n')
  writeFileSync(join(untracked, 'blob.bin'), Buffer.from([1, 2, 0]))
  writeFileSync(
    join(untracked, 'large.txt'),
    Array.from({ length: 5001 }, (_, index) => `line ${index}`).join('\n') + '\n',
  )
  writeFileSync(join(untracked, 'huge.txt'), 'a'.repeat(2 * 1024 * 1024 + 1))

  const unborn = join(scratch, 'unborn')
  initRepo(unborn)
  writeFileSync(join(unborn, 'first.txt'), 'first\n')

  const plain = join(scratch, 'plain')
  mkdirSync(plain)

  // A separate repository whose HEAD is a real merge, so commit detail can be
  // checked against the first parent rather than an empty file list.
  const merge = join(scratch, 'merge')
  initRepo(merge)
  writeFileSync(join(merge, 'base.txt'), 'base\n')
  git(merge, ['add', '-A'])
  git(merge, ['commit', '-qm', 'base'])
  git(merge, ['checkout', '-qb', 'side'])
  writeFileSync(join(merge, 'side.txt'), 'side\n')
  git(merge, ['add', '-A'])
  git(merge, ['commit', '-qm', 'side'])
  git(merge, ['checkout', '-q', 'main'])
  writeFileSync(join(merge, 'main.txt'), 'main\n')
  git(merge, ['add', '-A'])
  git(merge, ['commit', '-qm', 'main'])
  git(merge, ['merge', '-q', '--no-ff', 'side', '-m', 'merge side'])
  const mergeSha = git(merge, ['rev-parse', 'HEAD'])
  const mergeFirstParent = git(merge, ['rev-parse', 'HEAD^1'])
  const mergeSecondParent = git(merge, ['rev-parse', 'HEAD^2'])

  // A colocated Jujutsu repository: @ is a working-copy commit with changes,
  // its parent is an ordinary commit with `main`, and @ carries `feature`.
  let jjRepo = null
  let jjParentSha = null
  let jjHeadSha = null
  if (HAS_JJ) {
    jjRepo = join(scratch, 'jj')
    mkdirSync(jjRepo)
    jj(jjRepo, ['git', 'init'])
    writeFileSync(join(jjRepo, 'tracked.txt'), 'one\ntwo\n')
    writeFileSync(join(jjRepo, 'to-rename.txt'), 'r\n')
    writeFileSync(join(jjRepo, 'to-delete.txt'), 'd\n')
    writeFileSync(join(jjRepo, 'image.bin'), Buffer.from([0, 1, 2]))
    jj(jjRepo, ['describe', '-m', 'initial commit'])
    jj(jjRepo, ['bookmark', 'create', 'main', '-r', '@'])
    jjParentSha = jj(jjRepo, ['log', '-r', '@', '--no-graph', '-T', 'commit_id'])

    jj(jjRepo, ['new', '-m', 'second commit'])
    writeFileSync(join(jjRepo, 'tracked.txt'), 'one\ntwo\nthree\n')
    renameSync(join(jjRepo, 'to-rename.txt'), join(jjRepo, 'renamed.txt'))
    rmSync(join(jjRepo, 'to-delete.txt'))
    writeFileSync(join(jjRepo, 'added.txt'), 'added\n')
    writeFileSync(join(jjRepo, 'image.bin'), Buffer.from([9, 9, 0, 9]))
    jj(jjRepo, ['bookmark', 'create', 'feature', '-r', '@'])
    jj(jjRepo, ['status'])
    jjHeadSha = jj(jjRepo, ['log', '-r', '@', '--no-graph', '-T', 'commit_id'])
  }

  return {
    scratch,
    main,
    nested,
    unborn,
    plain,
    merge,
    jj: jjRepo,
    rootSha,
    headSha,
    mergeSha,
    mergeFirstParent,
    mergeSecondParent,
    jjParentSha,
    jjHeadSha,
  }
}

const fixture = buildFixture()
const mainPath = realpathSync(fixture.main)
after(() => {
  rmSync(fixture.scratch, { recursive: true, force: true })
})

const fakeFs = createFakeFs()
const fakeSubprocess = createFakeSubprocess()

const sessions = new Map([
  ['s-main', { header: { cwd: fixture.main } }],
  ['s-unborn', { header: { cwd: fixture.unborn } }],
  ['s-plain', { header: { cwd: fixture.plain } }],
  ['s-merge', { header: { cwd: fixture.merge } }],
  ['s-nocwd', { header: {} }],
])
if (fixture.jj !== null) sessions.set('s-jj', { header: { cwd: fixture.jj } })

/** A host context the handlers accept. */
function createHost(overrides = {}) {
  return {
    sessions: { get: id => sessions.get(id), list: () => [...sessions.values()] },
    fs: fakeFs,
    subprocess: fakeSubprocess,
    ...overrides,
  }
}

const handlers = createHandlers(createHost())

const REPOSITORY_CONFIG_ROUTE = '/api/vcs.repository-config'
const BATCH_SCOPE_ROUTE = '/api/vcs.batch-scope'
const REPOSITORY_PREVIEW_ROUTE = '/api/vcs.repository-preview'
const WATCH_ROUTE = '/api/vcs.watch'
const CHANGE_ROUTE = '/api/vcs.change'
const SNAPSHOT_ROUTE = '/api/vcs.snapshot'
const NAME_ROUTE = '/api/vcs.name'
const REVISION_ROUTE = '/api/vcs.revision'

/** Consume frames from the registered watch route while retaining a pending read across assertions. */
async function watchStream(t, handler, params) {
  const controller = new AbortController()
  t.after(() => controller.abort())
  const response = await handler(new Request(`http://127.0.0.1${route(WATCH_ROUTE, params)}`, { signal: controller.signal }))
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^text\/event-stream/u)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending
  async function next(timeout = 4_000) {
    pending ??= reader.read()
    let timer
    try {
      const result = await Promise.race([pending, new Promise(resolve => { timer = setTimeout(() => resolve(null), timeout) })])
      if (result === null) return null
      pending = undefined
      if (result.done) return { event: 'closed' }
      const [, event, data] = /^event: (\w+)\ndata: (.*)\n\n$/u.exec(decoder.decode(result.value))
      return { event, data: JSON.parse(data) }
    } finally {
      clearTimeout(timer)
    }
  }
  assert.deepEqual(await next(), { event: 'ready', data: {} })
  return {
    next,
    abort: () => controller.abort(),
    cancel: () => reader.cancel(),
    async domain(...domains) {
      const remaining = new Set(domains)
      let frame
      do {
        frame = await next()
        assert.equal(frame?.event, 'invalidate', `expected an invalidation for ${[...remaining].join(', ')}`)
        for (const domain of frame.data.domains) remaining.delete(domain)
      } while (remaining.size)
      return frame.data
    },
  }
}

function watchingHost(session, overrides) {
  const routes = new Map()
  const listeners = new Map()
  const cleanups = []
  apply(createHost({
    sessions: { get: id => id === session.id ? session : undefined },
    effect(register) { cleanups.push(register()) },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(listener)
      return () => listeners.get(event).delete(listener)
    },
    connection: { fetch: { register(route) { routes.set(route.path, route.fetch); return () => routes.delete(route.path) } } },
    ...overrides,
  }))
  return {
    routes,
    dispose() { for (const off of cleanups.reverse()) off() },
    event(type, data, seq) {
      for (const listener of listeners.get('session/event') ?? []) listener(session, { type, data, seq })
    },
  }
}

function watchFixture(t, vcs = 'git', overrides) {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'vcs-watch-')))
  const root = join(scratch, 'root')
  mkdirSync(root)
  if (vcs === 'git') {
    initRepo(root)
    writeFileSync(join(root, '.gitignore'), '*.ignored\n')
    mkdirSync(join(root, 'folder'))
    writeFileSync(join(root, 'folder', 'file.txt'), 'original\n')
    git(root, ['add', '-A'])
    git(root, ['commit', '-qm', 'initial'])
  } else if (vcs === 'jj' || vcs === 'colocated') {
    jj(root, ['git', 'init', vcs === 'colocated' ? '--colocate' : '--no-colocate'])
  }
  const sessionId = 'watch-session'
  const host = watchingHost({ id: sessionId, header: { cwd: root } }, overrides)
  t.after(() => {
    host.dispose()
    rmSync(scratch, { recursive: true, force: true })
  })
  return { ...host, scratch, root, params: { scopeId: sessionId, repo: root }, handler: host.routes.get(WATCH_ROUTE) }
}

function ptcDispatch(overrides = {}) {
  return {
    type: 'tool/ptc-dispatch', seq: 5,
    data: {
      rootCallId: 'code', parentCallId: 'code', subCallId: 'code:ptc:1',
      name: 'write', arguments: { file_path: 'folder/a.ts', content: 'hello' },
      isError: false, content: [], ...overrides,
    },
  }
}

test('PTC activity uses the parent turn of each session and targets the edited repository', t => {
  const listeners = new Map()
  const host = createDshHost(createHost({ on(name, listener) {
    listeners.set(name, listener)
    return () => listeners.delete(name)
  } }))
  const activity = []
  t.after(host.activity.subscribe(event => activity.push(event)))
  const emit = listeners.get('session/event')
  const main = { id: 'main', header: { cwd: fixture.main } }
  const child = { id: 'child', header: { cwd: fixture.nested, origin: 'subagent' } }
  emit(main, { type: 'turn/start', data: { turn: 3 } })
  emit(child, { type: 'turn/start', data: { turn: 1 } })
  emit(main, ptcDispatch({ isError: true }))
  emit(main, ptcDispatch({ name: 'read' }))
  emit(main, ptcDispatch({ name: 'apply_patch', arguments: [] }))
  emit(main, ptcDispatch({ name: 'str_replace_editor', arguments: { command: 'view', path: 'a.ts' } }))
  assert.deepEqual(activity, [])
  emit(main, ptcDispatch())
  emit(child, ptcDispatch({ name: 'apply_patch', arguments: { input: '*** Begin Patch' } }))
  assert.deepEqual(activity, [
    { kind: 'mutation-call', scope: 'main', turn: 3, call: 'code:ptc:1', path: join(fixture.main, 'folder/a.ts') },
    { kind: 'mutation-result', scope: 'main', turn: 3, call: 'code:ptc:1', failed: false },
    { kind: 'mutation-call', scope: 'child', turn: 1, call: 'code:ptc:1', path: null },
    { kind: 'mutation-result', scope: 'child', turn: 1, call: 'code:ptc:1', failed: false },
  ])
  emit(main, { type: 'turn/end', data: { turn: 3 } })
  listeners.get('session/disposed')(child)
  activity.length = 0
  emit(main, ptcDispatch())
  emit(child, ptcDispatch())
  assert.deepEqual(activity, [])
})

test('PTC writes record the subagent head even when run_code fails and no summary exists', async t => {
  const listeners = new Map()
  const tracker = createTurnTracker(createHost({ on(name, listener) {
    listeners.set(name, listener)
    return () => listeners.delete(name)
  } }))
  t.after(tracker.attach())
  const session = { id: 'child', header: { origin: 'subagent', cwd: fixture.main } }
  const emit = event => listeners.get('session/event')(session, event)
  emit({ type: 'turn/start', data: { turn: 1 } })
  emit(ptcDispatch({ isError: true }))
  emit(ptcDispatch({ name: 'read' }))
  emit(ptcDispatch({ name: 'str_replace_editor', arguments: { command: 'view', path: 'a.ts' } }))
  emit({ type: 'turn/end', data: { turn: 1 } })
  assert.equal(await tracker.read('child', 1), undefined)
  emit({ type: 'turn/start', data: { turn: 2 } })
  emit(ptcDispatch())
  emit({ type: 'tool/result', data: { turn: 2, message: { source: { callId: 'code' }, isError: true } } })
  await listeners.get('agent/turn-stopping')({ agent: { session }, turn: 2 })
  assert.equal((await tracker.read('child', 2))?.root, mainPath)
})

test('str_replace_editor checks command preconditions in activity, PTC dispatch, and subagent turn tracking', async t => {
  const validCalls = [
    { command: 'create', path: 'a.ts', file_text: 'export const x = 1\n' },
    { command: 'str_replace', path: 'a.ts', old_str: '1', new_str: '2' },
    { command: 'str_replace', path: 'a.ts', old_str: '2' },
    { command: 'insert', path: 'a.ts', insert_line: 0, new_str: '// top\n' },
  ]
  const rejectedCalls = [
    { command: 'view', path: 'a.ts' },
    { command: 'create', path: 'a.ts' },
    { command: 'create', path: '', file_text: 'x' },
    { command: 'create', path: 'a\0b.ts', file_text: 'x' },
    { command: 'str_replace', path: 'a.ts', old_str: '', new_str: 'b' },
    { command: 'str_replace', path: 'a.ts', old_str: 'a', new_str: 42 },
    { command: 'insert', path: 'a.ts', insert_line: -1, new_str: 'b' },
    { command: 'insert', path: 'a.ts', insert_line: 1.5, new_str: 'b' },
    { command: 'insert', path: 'a.ts', insert_line: 0 },
    'not json',
    '[]',
    undefined,
  ]

  const listeners = new Map()
  const on = (name, listener) => {
    const list = listeners.get(name) ?? []
    list.push(listener)
    listeners.set(name, list)
    return () => {
      const next = (listeners.get(name) ?? []).filter(entry => entry !== listener)
      listeners.set(name, next)
    }
  }
  const emit = (session, event) => {
    for (const listener of listeners.get('session/event') ?? []) listener(session, event)
  }
  const stopTurn = async payload => {
    for (const listener of listeners.get('agent/turn-stopping') ?? []) await listener(payload)
  }
  const host = createDshHost(createHost({ on }))
  const tracker = createTurnTracker(createHost({ on }))
  const activity = []
  t.after(host.activity.subscribe(event => activity.push(event)))
  t.after(tracker.attach())

  const child = { id: 'child', header: { origin: 'subagent', cwd: fixture.main } }
  const callEvent = (turn, callId, args) => ({
    type: 'tool/call',
    data: {
      turn, callId, name: 'str_replace_editor',
      arguments: typeof args === 'string' || args === undefined ? args : JSON.stringify(args),
    },
  })
  const resultEvent = (turn, callId) => ({
    type: 'tool/result',
    data: { turn, message: { source: { callId }, isError: false } },
  })

  // Rejected tool calls emit no mutation-call activity and never mark a subagent turn.
  emit(child, { type: 'turn/start', data: { turn: 1 } })
  for (const [index, args] of rejectedCalls.entries()) {
    const callId = `bad-${index}`
    emit(child, callEvent(1, callId, args))
    emit(child, resultEvent(1, callId))
    if (typeof args === 'object' && args !== null) {
      emit(child, ptcDispatch({ name: 'str_replace_editor', arguments: args }))
    }
  }
  assert.deepEqual(activity.filter(event => event.kind === 'mutation-call'), [])
  await stopTurn({ agent: { session: child }, turn: 1 })
  emit(child, { type: 'turn/end', data: { turn: 1 } })
  assert.equal(await tracker.read('child', 1), undefined)

  // Each valid mutating command emits mutation-call activity and records the subagent turn head.
  for (const [index, args] of validCalls.entries()) {
    const turn = index + 2
    const callId = `ok-${index}`
    activity.length = 0
    emit(child, { type: 'turn/start', data: { turn } })
    emit(child, callEvent(turn, callId, args))
    assert.deepEqual(activity, [
      { kind: 'mutation-call', scope: 'child', turn, call: callId, path: join(fixture.main, 'a.ts') },
    ])
    emit(child, resultEvent(turn, callId))
    await stopTurn({ agent: { session: child }, turn })
    assert.equal((await tracker.read('child', turn))?.root, mainPath)

    const ptcTurn = turn + 10
    activity.length = 0
    emit(child, { type: 'turn/start', data: { turn: ptcTurn } })
    emit(child, ptcDispatch({ name: 'str_replace_editor', arguments: args }))
    assert.deepEqual(activity, [
      { kind: 'mutation-call', scope: 'child', turn: ptcTurn, call: 'code:ptc:1', path: join(fixture.main, 'a.ts') },
      { kind: 'mutation-result', scope: 'child', turn: ptcTurn, call: 'code:ptc:1', failed: false },
    ])
    await stopTurn({ agent: { session: child }, turn: ptcTurn })
    assert.equal((await tracker.read('child', ptcTurn))?.root, mainPath)
  }

  // Oversized create payloads still emit mutation-call (with path: null) and mark the turn.
  const hugeArgs = JSON.stringify({ command: 'create', path: 'big.ts', file_text: 'x'.repeat(140_000) })
  activity.length = 0
  emit(child, { type: 'turn/start', data: { turn: 20 } })
  emit(child, callEvent(20, 'huge', hugeArgs))
  assert.deepEqual(activity, [
    { kind: 'mutation-call', scope: 'child', turn: 20, call: 'huge', path: null },
  ])
  emit(child, resultEvent(20, 'huge'))
  await stopTurn({ agent: { session: child }, turn: 20 })
  assert.equal((await tracker.read('child', 20))?.root, mainPath)
})

test('watch invalidates aggregate history once when a changed Agent turn ends', { skip: NO_WATCH }, async t => {
  const { handler, params, event } = watchFixture(t)
  const stream = await watchStream(t, handler, params)
  event('tool/call', { turn: 1, name: 'edit', callId: 'other-repo', arguments: '{"path":"../other/file.txt"}' })
  event('tool/result', { turn: 1, message: { source: { callId: 'other-repo' } } })
  assert.equal(await stream.next(250), null, 'the unselected repository does not invalidate the current working tree')
  event('turn/end', { turn: 1 })
  assert.deepEqual(await stream.domain('activity'), { domains: ['activity'] })
  event('turn/end', { turn: 1 })
  event('turn/end', { turn: 2 })
  assert.equal(await stream.next(250), null, 'duplicate or unchanged ends do not announce another refresh')
})

test('watch observes non-colocated Jujutsu operation heads and snapshots a hidden changed turn once across streams', { skip: !HAS_JJ || NO_WATCH, timeout: 12_000 }, async t => {
  let snapshots = 0
  const summaries = new Map()
  const { handler, params, event, root, routes } = watchFixture(t, 'jj', {
    workspaceChanges: { summary: (_sessionId, seq) => summaries.get(seq) },
    subprocess: {
      ...fakeSubprocess,
      spawn(spec) {
        if (spec.argv.some(arg => arg.includes('commit_id')) && !spec.argv.includes('--ignore-working-copy')) snapshots += 1
        return fakeSubprocess.spawn(spec)
      },
    },
  })
  const active = await watchStream(t, handler, params)
  jj(root, ['describe', '-m', 'external description'])
  await active.domain('history')
  assert.equal(snapshots, 0)

  event('tool/call', { turn: 1, name: 'read', callId: 'r' })
  event('tool/result', { turn: 1, message: { source: { callId: 'r' } } })
  event('tool/call', { turn: 1, name: 'edit', callId: 'error' })
  event('tool/result', { turn: 1, message: { isError: true, source: { callId: 'error' } } })
  event('turn/end', { turn: 1 })
  assert.equal(await active.next(400), null)
  await active.cancel()

  const before = recordedJjHead(root)
  writeFileSync(join(root, 'written.txt'), 'changed by a tool\n')
  event('turn/end', { turn: 2 })
  event('workspace/changes', { turn: 2 }, 11)
  summaries.set(11, { cwd: root, total: 1, files: [{ path: 'written.txt' }] })
  assert.equal(recordedJjHead(root), before, 'a hidden stream defers the changed turn')

  const [first, second] = await Promise.all([watchStream(t, handler, params), watchStream(t, handler, params)])
  // The initial turn can announce activity in a separate frame after the snapshot.
  await Promise.all([first.domain('history', 'activity'), second.domain('history')])
  const status = await call(routes.get('/api/vcs.status'), route('/api/vcs.status', { ...params, readOnly: 1 }))
  assert.notEqual(status.body.workingCopy.commitId, before)
  event('workspace/changes', { turn: 2 }, 12)
  summaries.set(12, summaries.get(11))
  event('turn/end', { turn: 2 })
  assert.equal(await first.next(400), null)
  assert.equal(snapshots, 1)
})

const recordedJjHead = cwd => jj(cwd, ['--ignore-working-copy', '--at-op=@', 'log', '-r', '@', '--no-graph', '-T', 'commit_id'])

function sharedJjFixture(t, vcs) {
  const fixture = watchFixture(t, vcs, {
    get(name) {
      if (name !== 'workspaceRegistry') return undefined
      return {
        get: id => id === 'w1' ? { defaultEnvironmentId: 'env1' } : undefined,
        environments: { mainDirectory: id => id === 'env1' ? fixture.root : undefined },
      }
    },
  })
  return { ...fixture, scopeId: workspaceScopeId('w1') }
}

test('the adapter binds temporary Git readers to their DSH session or workspace', { skip: !HAS_JJ }, async t => {
  const { root, params, routes, scopeId } = sharedJjFixture(t, 'colocated')
  writeFileSync(join(root, 'story'), 'base\n')
  jj(root, ['describe', '-m', 'base'])
  jj(root, ['new'])
  const head = recordedJjHead(root)
  const path = '/api/vcs.status'
  const status = query => call(routes.get(path), route(path, { ...params, view: 'git-readonly', ...query }))
  const session = await status({})
  const workbench = await status({ scopeId })
  assert.equal(session.body.gitUpdate, 'ready', JSON.stringify(session.body))
  assert.equal(session.body.updateHead, head)
  assert.equal(workbench.body.gitUpdate, 'ready')
  assert.equal(workbench.body.updateHead, head)
  assert.notEqual(workbench.body.viewKey, session.body.viewKey)
  const crossed = await status({ scopeId, viewKey: session.body.viewKey })
  assert.equal(crossed.body.error.code, 'not-a-repo')
})

test('a colocated turn reaches the workbench and recording requires its own review', { skip: !HAS_JJ || NO_WATCH, timeout: 12_000 }, async t => {
  const { root, params, routes, scopeId, event, handler } = sharedJjFixture(t, 'colocated')
  const file = join(root, 'story')
  writeFileSync(file, 'before\n')
  jj(root, ['describe', '-m', 'base'])
  jj(root, ['new'])
  const head = recordedJjHead(root)
  const stream = await watchStream(t, handler, { ...params, scopeId })
  event('turn/start', { turn: 1 }, 1)
  writeFileSync(file, 'after\n')
  event('workspace/changes', { turn: 1 }, 2)
  event('turn/end', { turn: 1 }, 3)
  await stream.domain('activity')
  assert.equal(recordedJjHead(root), head)

  const snapshot = routes.get(SNAPSHOT_ROUTE)
  const query = { ...params, selected: root, head }
  const preview = await call(snapshot, route(SNAPSHOT_ROUTE, query))
  assert.equal(preview.status, 200, JSON.stringify(preview.body))
  const { workspace, fingerprint } = preview.body
  const body = { ...params, head, selected: [root], workspace, fingerprint }
  const reviewed = await call(snapshot, route(SNAPSHOT_ROUTE, { ...query, scopeId }))
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body))
  assert.notEqual(reviewed.body.fingerprint, fingerprint)
  const crossed = await postJson(snapshot, SNAPSHOT_ROUTE, { ...body, scopeId })
  assert.deepEqual([crossed.status, crossed.body.error?.code], [409, 'worktree-stale'])
  assert.equal(recordedJjHead(root), head)
  const result = await postJson(snapshot, SNAPSHOT_ROUTE, { ...body, scopeId, fingerprint: reviewed.body.fingerprint })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.equal(jj(root, ['--ignore-working-copy', '--at-op=@', 'file', 'show', '-r', '@', 'story']), 'after')
})

test('the registered workbench and session can operate on the same Jujutsu checkout', { skip: !HAS_JJ }, async t => {
  const { root, params, routes, scopeId } = sharedJjFixture(t, 'jj')
  const listed = await call(routes.get('/api/vcs.repositories'), route('/api/vcs.repositories', { scopeId }))
  assert.equal(listed.body.cwd, root)

  const change = routes.get(CHANGE_ROUTE)
  const operation = () => jj(root, ['--ignore-working-copy', 'op', 'log', '--no-graph', '-n', '1', '-T', 'id'])
  const before = operation()
  const head = recordedJjHead(root)
  const query = { ...params, selected: root, head }
  const impact = await call(change, route(CHANGE_ROUTE, query))
  assert.equal(impact.status, 200)
  assert.equal(impact.body.head, head)
  const body = { ...params, head, selected: [root], workspace: impact.body.workspace, action: 'new' }
  const workbench = await call(change, route(CHANGE_ROUTE, { ...query, scopeId }))
  assert.equal(workbench.status, 200)
  assert.equal(workbench.body.head, impact.body.head)
  assert.equal(workbench.body.workspace, impact.body.workspace)
  assert.equal(operation(), before)
  assert.equal(recordedJjHead(root), head)

  const created = await postJson(change, CHANGE_ROUTE, { ...body, scopeId })
  assert.equal(created.status, 200)
  assert.notEqual(created.body.head, head)
  assert.equal(recordedJjHead(root), created.body.head)
  const stale = await postJson(change, CHANGE_ROUTE, body)
  assert.deepEqual([stale.status, stale.body.error?.code], [409, 'worktree-stale'])
  assert.equal(recordedJjHead(root), created.body.head)
})

test('apply registers every GET and POST route inside the fence and honors enabled: false', async () => {
  const routes = []
  const ctx = {
    sessions: { get: id => sessions.get(id) },
    fs: fakeFs,
    subprocess: fakeSubprocess,
    effect(fn) {
      const dispose = fn()
      assert.equal(typeof dispose, 'function')
      return dispose
    },
    connection: {
      fetch: {
        register(r) {
          assert.ok(!routes.some(route => route.path === r.path), `Duplicate exact route: ${r.path}`)
          routes.push(r)
          return async () => {}
        },
      },
    },
  }

  apply(ctx, undefined)
  assert.deepEqual(routes.filter(r => r.path !== REPOSITORY_CONFIG_ROUTE && r.path !== REPOSITORY_PREVIEW_ROUTE).map(r => r.path), [
    '/api/vcs.repositories',
    '/api/vcs.batch-scope',
    '/api/vcs.repository-scan',
    '/api/vcs.overview',
    '/api/vcs.activity',
    '/api/vcs.watch',
    '/api/vcs.status',
    '/api/vcs.branches',
    '/api/vcs.refs',
    '/api/vcs.remote-tags',
    '/api/vcs.remotes',
    '/api/vcs.untracked',
    '/api/vcs.diff',
    '/api/vcs.file',
    '/api/vcs.edit',
    '/api/vcs.files',
    '/api/vcs.tree',
    '/api/vcs.tree-search',
    '/api/vcs.content-search',
    '/api/vcs.compare',
    '/api/vcs.log',
    '/api/vcs.operations',
    '/api/vcs.operation',
    '/api/vcs.recovery',
    '/api/vcs.commit',
    '/api/vcs.avatar',
    '/api/vcs.stash',
    '/api/vcs.stash-check',
    '/api/vcs.turn',
    '/api/vcs.fetch',
    '/api/vcs.sync',
    '/api/vcs.switch',
    '/api/vcs.branch',
    '/api/vcs.tag',
    '/api/vcs.commit-op',
    CHANGE_ROUTE,
    SNAPSHOT_ROUTE,
    NAME_ROUTE,
    REVISION_ROUTE,
    '/api/vcs.worktree',
    '/api/vcs.stage',
    '/api/vcs.stage-history',
  ])
  assert.deepEqual(
    routes.filter(r => r.path === REPOSITORY_CONFIG_ROUTE || r.path === REPOSITORY_PREVIEW_ROUTE)
      .flatMap(r => r.methods.map(method => `${method} ${r.path}`)).sort(),
    [`GET ${REPOSITORY_CONFIG_ROUTE}`, `GET ${REPOSITORY_PREVIEW_ROUTE}`, `POST ${REPOSITORY_CONFIG_ROUTE}`],
  )
  const postPaths = new Set([
    '/api/vcs.recovery',
    '/api/vcs.remote-tags',
    '/api/vcs.batch-scope', '/api/vcs.files', '/api/vcs.fetch', '/api/vcs.sync', '/api/vcs.switch',
    '/api/vcs.branch', '/api/vcs.tag', '/api/vcs.commit-op', '/api/vcs.worktree', '/api/vcs.stage', '/api/vcs.stage-history',
  ])
  const getAndPostPaths = new Set(['/api/vcs.stash', '/api/vcs.edit', CHANGE_ROUTE, SNAPSHOT_ROUTE, NAME_ROUTE, REVISION_ROUTE])
  for (const registered of routes) {
    if (getAndPostPaths.has(registered.path)) {
      assert.deepEqual(registered.methods, ['GET', 'POST'])
    } else if (registered.path !== REPOSITORY_CONFIG_ROUTE && registered.path !== REPOSITORY_PREVIEW_ROUTE) {
      assert.deepEqual(registered.methods, postPaths.has(registered.path) ? ['POST'] : ['GET'])
    }
    assert.equal(registered.requestBody, 'buffered')
  }

  const statusRoute = routes.find(r => r.path === '/api/vcs.status')
  const response = await statusRoute.fetch(new Request(
    `http://127.0.0.1${route('/api/vcs.status', { scopeId: 's-main', repo: mainPath })}`,
  ))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')

  const refsRoute = routes.find(r => r.path === '/api/vcs.refs')
  const local = await refsRoute.fetch(new Request(`http://127.0.0.1${route('/api/vcs.refs', {
    scopeId: 's-main', repo: mainPath, kind: 'branch', name: 'main',
  })}`))
  assert.equal(local.status, 200)
  assert.equal((await local.json()).entries[0].ref, 'refs/heads/main')

  // A read stops with the browser; the write keeps going once it has started.
  const left = new AbortController()
  left.abort()
  await assert.rejects(
    statusRoute.fetch(new Request(
      `http://127.0.0.1${route('/api/vcs.status', { scopeId: 's-main', repo: mainPath })}`,
      { signal: left.signal },
    )),
    error => error.name === 'AbortError',
  )
  const remoteTags = routes.find(r => r.path === '/api/vcs.remote-tags')
  await assert.rejects(remoteTags.fetch(new Request('http://127.0.0.1/api/vcs.remote-tags', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: left.signal,
    body: JSON.stringify({ scopeId: 's-main', repo: mainPath, remote: 'origin' }),
  })), { name: 'AbortError' })
  const fetchRoute = routes.find(r => r.path === '/api/vcs.fetch')
  const fetchRequest = mode => new Request('http://127.0.0.1/api/vcs.fetch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scopeId: 's-main', repo: mainPath, mode }),
    signal: left.signal,
  })
  await assert.rejects(fetchRoute.fetch(fetchRequest('auto')), { name: 'AbortError' })
  const manualFetch = await fetchRoute.fetch(fetchRequest('manual'))
  assert.equal(manualFetch.status, 409)
  const manualFetchBody = await manualFetch.json()
  assert.equal(manualFetchBody.error.code, 'no-remote')
  assert.match(manualFetchBody.error.message, /configured remote/u)

  const syncRoute = routes.find(r => r.path === '/api/vcs.sync')
  const syncResponse = await syncRoute.fetch(new Request('http://127.0.0.1/api/vcs.sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scopeId: 's-main', repo: mainPath }),
    signal: left.signal,
  }))
  assert.equal(syncResponse.status, 409)
  assert.equal((await syncResponse.json()).error.code, 'no-upstream')

  // A switch to the checked-out branch is a no-op, and the write ignores the
  // browser's abort like sync does.
  const switchRoute = routes.find(r => r.path === '/api/vcs.switch')
  const switchResponse = await switchRoute.fetch(new Request('http://127.0.0.1/api/vcs.switch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scopeId: 's-main', repo: mainPath, branch: 'main' }),
    signal: left.signal,
  }))
  assert.equal(switchResponse.status, 200)
  assert.deepEqual(await switchResponse.json(), { branch: 'main' })

  const disabled = []
  apply({
    ...ctx,
    connection: { fetch: { register: r => { disabled.push(r); return async () => {} } } },
  }, { enabled: false })
  assert.deepEqual(disabled, [])
})

test('normalizeConfig turns the feature off only for a literal enabled: false', () => {
  assert.deepEqual(normalizeConfig(undefined), { enabled: true })
  assert.deepEqual(normalizeConfig(null), { enabled: true })
  assert.deepEqual(normalizeConfig({}), { enabled: true })
  assert.deepEqual(normalizeConfig({ enabled: true }), { enabled: true })
  assert.deepEqual(normalizeConfig({ enabled: 'false' }), { enabled: true })
  assert.deepEqual(normalizeConfig({ enabled: 0 }), { enabled: true })
  assert.deepEqual(normalizeConfig({ enabled: false }), { enabled: false })
})

test('vcs.turn records each turn\'s active branch across switches, validates inputs, and cleans up', async () => {
  const repoDir = join(fixture.scratch, 'turn-branches')
  initRepo(repoDir)
  writeFileSync(join(repoDir, 'file.txt'), 'v1\n')
  git(repoDir, ['add', '-A'])
  git(repoDir, ['commit', '-qm', 'base'])

  const listeners = new Map()
  const turnSessions = new Map([
    ['s-turns', { id: 's-turns', header: { cwd: repoDir } }],
    ['s-unborn', { id: 's-unborn', header: { cwd: fixture.unborn } }],
    ['s-plain', { id: 's-plain', header: { cwd: fixture.plain } }],
    ['s-nocwd', { id: 's-nocwd', header: {} }],
  ])
  const summaries = new Map([
    ['s-turns:11', { turn: 1, cwd: repoDir, files: [{ path: 'file.txt', display: 'file.txt', added: 4, deleted: 1 }], total: 1, added: 4, deleted: 1, snapshot: { before: 'a', after: 'b' } }],
    ['s-turns:22', { turn: 2, cwd: repoDir, files: [], total: 3, added: 18, deleted: 5 }],
    ['s-turns:33', { turn: 3, cwd: repoDir, files: [], total: 2, added: 9, deleted: 0 }],
    ['s-plain:44', { turn: 1, cwd: fixture.plain, files: [], total: 1, added: 7, deleted: 0 }],
  ])

  const emit = (name, ...args) => {
    for (const fn of listeners.get(name) ?? []) fn(...args)
  }
  const emitStopping = async (session, turn) => {
    for (const fn of listeners.get('agent/turn-stopping') ?? []) {
      const bail = await fn({ agent: { session }, turn })
      assert.equal(bail, undefined, 'agent/turn-stopping listener must not return a Cordis bail value')
    }
  }

  const host = {
    sessions: { get: id => turnSessions.get(id) },
    fs: fakeFs,
    subprocess: fakeSubprocess,
    on(name, fn) {
      const list = listeners.get(name) ?? []
      list.push(fn)
      listeners.set(name, list)
      return () => {
        const index = list.indexOf(fn)
        if (index >= 0) list.splice(index, 1)
      }
    },
    // Cordis exposes optional services via ctx.get() while direct property read throws without inject.
    get(name) {
      if (name === 'workspaceChanges') {
        return {
          summary: (sessionId, seq) => summaries.get(`${sessionId}:${seq}`),
        }
      }
      return undefined
    },
    get workspaceChanges() {
      throw new Error('handlers must resolve workspaceChanges via ctx.get when present')
    },
  }

  const tracker = createTurnTracker(host)
  const detach = tracker.attach()
  const turnHandlers = createHandlers(host, { turnTracker: tracker })
  const session = turnSessions.get('s-turns')

  try {
    // Turn 1 runs on `main`.
    emit('session/event', session, { type: 'turn/start', seq: 1, data: { turn: 1 } })
    emit('session/event', session, { type: 'tool/result', seq: 10, data: { turn: 1, message: { isError: false } } })
    await emitStopping(session, 1)
    emit('session/event', session, { type: 'turn/end', seq: 12, data: { turn: 1 } })

    // Turn 2 checks out `feat/round-2` before stopping.
    git(repoDir, ['checkout', '-qb', 'feat/round-2'])
    emit('session/event', session, { type: 'turn/start', seq: 13, data: { turn: 2 } })
    emit('session/event', session, { type: 'tool/result', seq: 21, data: { turn: 2, message: { isError: false } } })
    await emitStopping(session, 2)
    emit('session/event', session, { type: 'turn/end', seq: 23, data: { turn: 2 } })

    // Turn 3 detaches HEAD and ends abruptly without `agent/turn-stopping`.
    git(repoDir, ['checkout', '-q', '--detach', 'HEAD'])
    emit('session/event', session, { type: 'turn/start', seq: 24, data: { turn: 3 } })
    emit('session/event', session, { type: 'tool/result', seq: 32, data: { turn: 3, message: { isError: false } } })
    emit('session/event', session, { type: 'turn/end', seq: 34, data: { turn: 3 } })

    // Turn 4 has a recorded head (`detached`) without a workspaceChanges summary.
    emit('session/event', session, { type: 'turn/start', seq: 35, data: { turn: 4 } })
    emit('session/event', session, { type: 'tool/result', seq: 36, data: { turn: 4, message: { isError: false } } })
    await emitStopping(session, 4)
    emit('session/event', session, { type: 'turn/end', seq: 37, data: { turn: 4 } })

    // Each turn keeps the branch on which that turn ran, and never leaks cwd/snapshot/files.
    const t1 = await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 1, seq: 11 }))
    assert.equal(t1.status, 200)
    assert.deepEqual(t1.body, {
      turn: 1,
      head: { kind: 'branch', name: 'main' },
      changed: 1,
      added: 4,
      deleted: 1,
      graphs: [{ path: realpathSync(repoDir), name: 'turn-branches', files: 1 }],
    })

    const t2 = await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 2, seq: 22 }))
    assert.equal(t2.status, 200)
    assert.deepEqual(t2.body, {
      turn: 2,
      head: { kind: 'branch', name: 'feat/round-2' },
      changed: 3,
      added: 18,
      deleted: 5,
    })

    const t3 = await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 3, seq: 33 }))
    assert.equal(t3.status, 200)
    assert.deepEqual(t3.body, {
      turn: 3,
      head: { kind: 'detached' },
      changed: 2,
      added: 9,
      deleted: 0,
    })

    const t4 = await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 4 }))
    assert.equal(t4.status, 200)
    assert.deepEqual(t4.body, {
      turn: 4,
      head: { kind: 'detached' },
      changed: null,
      added: null,
      deleted: null,
    })

    // Unborn repository records `unborn`; plain directory records `head: null`.
    const unbornSession = turnSessions.get('s-unborn')
    emit('session/event', unbornSession, { type: 'turn/start', seq: 1, data: { turn: 1 } })
    emit('session/event', unbornSession, { type: 'tool/result', seq: 2, data: { turn: 1, message: { isError: false } } })
    await emitStopping(unbornSession, 1)
    const unborn = await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-unborn', turn: 1 }))
    assert.equal(unborn.status, 200)
    assert.deepEqual(unborn.body.head, { kind: 'unborn' })

    const plainSession = turnSessions.get('s-plain')
    emit('session/event', plainSession, { type: 'turn/start', seq: 1, data: { turn: 1 } })
    emit('session/event', plainSession, { type: 'tool/result', seq: 2, data: { turn: 1, message: { isError: false } } })
    await emitStopping(plainSession, 1)
    const plain = await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-plain', turn: 1, seq: 44 }))
    assert.equal(plain.status, 200)
    assert.deepEqual(plain.body, { turn: 1, head: null, changed: 1, added: 7, deleted: 0 })

    // Validation & missing-turn refusals.
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { turn: 1 }))).status, 400)
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 'missing', turn: 1 }))).status, 409)
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-nocwd', turn: 1 }))).status, 409)
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 0 }))).status, 400)
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 1, seq: -1 }))).status, 400)
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 2, seq: 11 }))).status, 400)
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 99, seq: 999 }))).status, 404)

    // Session disposal clears recorded heads.
    summaries.clear()
    emit('session/disposed', session)
    assert.equal((await call(turnHandlers.turn, route('/api/vcs.turn', { scopeId: 's-turns', turn: 1 }))).status, 404)
  } finally {
    detach()
    rmSync(repoDir, { recursive: true, force: true })
  }
})

test('vcs.turn records Jujutsu working-copy change ids without snapshotting', { skip: !HAS_JJ }, async () => {
  const opBefore = jj(fixture.jj, ['op', 'log', '--no-graph', '--ignore-working-copy', '-n', '1', '-T', 'id.short(12)'])
  const expectedChangeId = jj(fixture.jj, ['log', '--no-graph', '--ignore-working-copy', '-r', '@', '-T', 'change_id'])
  const listeners = new Map()
  const jjSession = { id: 's-jj', header: { cwd: fixture.jj } }
  const host = createHost({
    on(name, fn) {
      listeners.set(name, fn)
      return () => { listeners.delete(name) }
    },
    workspaceChanges: {
      summary: (_id, seq) => (seq === 7 ? { turn: 1, cwd: fixture.jj, files: [], total: 2, added: 11, deleted: 3 } : undefined),
    },
  })
  const tracker = createTurnTracker(host)
  const detach = tracker.attach()
  const jjHandlers = createHandlers(host, { turnTracker: tracker })
  try {
    listeners.get('session/event')(jjSession, { type: 'turn/start', seq: 1, data: { turn: 1 } })
    listeners.get('session/event')(jjSession, { type: 'tool/result', seq: 6, data: { turn: 1, message: { isError: false } } })
    await listeners.get('agent/turn-stopping')({ agent: { session: jjSession }, turn: 1 })
    const answer = await call(jjHandlers.turn, route('/api/vcs.turn', { scopeId: 's-jj', turn: 1, seq: 7 }))
    assert.equal(answer.status, 200)
    assert.deepEqual(answer.body, {
      turn: 1,
      head: { kind: 'workingCopy', changeId: expectedChangeId },
      changed: 2,
      added: 11,
      deleted: 3,
    })
    const opAfter = jj(fixture.jj, ['op', 'log', '--no-graph', '--ignore-working-copy', '-n', '1', '-T', 'id.short(12)'])
    assert.equal(opAfter, opBefore, 'turn head capture must not write a jj working-copy snapshot')
  } finally {
    detach()
  }
})

test('workspace scope ids resolve through workspaceRegistry, omit sessionId on config writes, and reject invalid ids', async () => {
  assert.equal(workspaceScopeId('alpha'), 'ws:alpha')
  assert.equal(parseWorkspaceScopeId('ws:alpha'), 'alpha')
  assert.equal(parseWorkspaceScopeId('s-main'), null)
  assert.equal(parseWorkspaceScopeId('ws:'), null)
  assert.equal(parseWorkspaceScopeId('ws:bad\0id'), null)

  const wsRoot = mkdtempSync(join(tmpdir(), 'vcs-ws-scope-'))
  try {
    initRepo(wsRoot)
    writeFileSync(join(wsRoot, 'hello.txt'), 'world\n')
    git(wsRoot, ['add', '-A'])
    git(wsRoot, ['commit', '-qm', 'ws initial'])

    const workspaces = new Map([
      ['ws-1', { id: 'ws-1', defaultEnvironmentId: 'env-1', title: 'Workspace One' }],
      ['ws-empty', { id: 'ws-empty', defaultEnvironmentId: 'env-empty', title: 'Empty Path' }],
      ['ws-orphan', { id: 'ws-orphan', defaultEnvironmentId: 'env-missing', title: 'Missing Environment' }],
    ])
    const environments = new Map([
      ['env-1', wsRoot],
      ['env-empty', ''],
    ])
    const writePolicies = []
    const writeOptions = []
    const baseFs = createFakeFs()
    const trackingFs = {
      ...baseFs,
      async writeText(target, content, options, _signal, policy) {
        writeOptions.push(options)
        writePolicies.push(policy)
        await mkdir(dirname(target.targetKey), { recursive: true })
        await writeFile(target.targetKey, content, 'utf8')
        return { version: 'written' }
      },
    }
    let turnSummaryCalled = false
    const hostWithRegistry = createHost({
      fs: trackingFs,
      get(name) {
        if (name === 'workspaceRegistry') {
          return {
            get: id => workspaces.get(id),
            environments: {
              mainDirectory(envId) {
                if (!environments.has(envId)) throw new Error(`unknown environment: ${envId}`)
                return environments.get(envId)
              },
            },
          }
        }
        if (name === 'workspaceChanges') return { summary: () => { turnSummaryCalled = true; return null } }
        return undefined
      },
    })
    const wsHandlers = createHandlers(hostWithRegistry)

    // Valid workspace scope lists repositories from the registered directory.
    const listed = await call(wsHandlers.repositories, route('/api/vcs.repositories', { scopeId: workspaceScopeId('ws-1') }))
    assert.equal(listed.status, 200)
    assert.equal(listed.body.cwd, realpathSync(wsRoot))
    assert.equal(listed.body.repositories.length, 1)

    // Existing session scopes keep working beside workspace scopes.
    const sessionListed = await call(wsHandlers.repositories, route('/api/vcs.repositories', { scopeId: 's-main' }))
    assert.equal(sessionListed.status, 200)

    // Rejected workspace scopes: missing id, malformed empty prefix, empty path, missing environment, and missing service.
    for (const badScope of [workspaceScopeId('missing'), 'ws:', workspaceScopeId('ws-empty'), workspaceScopeId('ws-orphan')]) {
      const denied = await call(wsHandlers.repositories, route('/api/vcs.repositories', { scopeId: badScope }))
      assert.equal(denied.status, 409, `expected 409 for ${badScope}`)
    }
    const noRegistryHandlers = createHandlers(createHost())
    const noRegistry = await call(noRegistryHandlers.repositories, route('/api/vcs.repositories', { scopeId: workspaceScopeId('ws-1') }))
    assert.equal(noRegistry.status, 409)

    // Saving repository config for a workspace scope omits sessionId while keeping workspace-write containment.
    const beforeCfg = await call(wsHandlers.repositoryConfig, route(REPOSITORY_CONFIG_ROUTE, { scopeId: workspaceScopeId('ws-1') }))
    assert.equal(beforeCfg.status, 200)
    const saved = await postJson(wsHandlers.saveRepositoryConfig, REPOSITORY_CONFIG_ROUTE, {
      scopeId: workspaceScopeId('ws-1'),
      revision: beforeCfg.body.revision,
      scanDirectories: [],
      repositories: [],
      repositoryLimit: 100,
    })
    assert.equal(saved.status, 200)
    assert.equal(writePolicies.length, 1)
    assert.deepEqual(writeOptions[0], { createMode: 0o644, expected: { kind: 'createIfAbsent' } })
    assert.equal(writePolicies[0].mode, 'workspace-write')
    assert.equal(writePolicies[0].workspaceRoot, realpathSync(wsRoot))
    assert.equal(writePolicies[0].sessionId, undefined)
    assert.equal(saved.body.batchScope, 'all')

    // Saving the batch scope keeps the same workspace-write containment and omits sessionId.
    const savedScope = await postJson(wsHandlers.saveBatchScope, BATCH_SCOPE_ROUTE, {
      scopeId: workspaceScopeId('ws-1'),
      revision: saved.body.revision,
      batchScope: 'clean',
    })
    assert.equal(savedScope.status, 200)
    assert.equal(savedScope.body.batchScope, 'clean')
    assert.equal(writePolicies.length, 2)
    assert.equal(writePolicies[1].mode, 'workspace-write')
    assert.equal(writePolicies[1].workspaceRoot, realpathSync(wsRoot))
    assert.equal(writePolicies[1].sessionId, undefined)
    const listedAfter = await call(wsHandlers.repositories, route('/api/vcs.repositories', { scopeId: workspaceScopeId('ws-1') }))
    assert.equal(listedAfter.status, 200)
    assert.equal(listedAfter.body.batchScope, 'clean')

    const updated = await postJson(wsHandlers.saveBatchScope, BATCH_SCOPE_ROUTE, {
      scopeId: workspaceScopeId('ws-1'), revision: savedScope.body.revision, batchScope: 'all',
    })
    assert.equal(updated.status, 200)
    assert.deepEqual(writeOptions[2], { createMode: 0o644, expected: { kind: 'replaceIfVersion', version: 'fixture' } })

    // Turn lookup ignores workspace scopes cleanly without consulting session turn summaries.
    const turnAnswer = await call(wsHandlers.turn, route('/api/vcs.turn', { scopeId: workspaceScopeId('ws-1'), turn: 1, seq: 1 }))
    assert.equal(turnAnswer.status, 404)
    assert.equal(turnSummaryCalled, false)
  } finally {
    rmSync(wsRoot, { recursive: true, force: true })
  }
})
