import assert from 'node:assert/strict'
import test from 'node:test'

import {
  NATIVE_CHANGES_ID, nativeChangesEntry, nativeChangesFace, groupChangesFace, changesTurn, TURN_TAIL_SLOT,
} from '../lib/client/native-changes.js'

/** A mutable source shaped like the stores DSH injects. */
function source(value) {
  return { value, getSnapshot() { return this.value }, subscribe: () => () => undefined }
}

const summaryUrl = (sessionId, seq) => `api/changes.summary?${new URLSearchParams({ sessionId, seq: String(seq) })}`
const diffUrl = (sessionId, seq, index) => (
  `api/changes.diff?${new URLSearchParams({ sessionId, seq: String(seq), index: String(index) })}`
)

const file = (path, added, deleted) => ({ path, display: path, added, deleted })
const recorded = {
  turn: 3, cwd: '/ws', total: 4, added: 10, deleted: 4,
  files: [file('a.ts', 1, 0), file('/out/b.ts', 2, 1), file('c.ts', 3, 0), file('/out/d.ts', 4, 3)],
}
const outside = { files: [1, 3], added: 6, deleted: 4 }

/** DSH's registration with recorded calls; `overrides` replaces injected members. */
function nativeEntry(overrides = {}) {
  const calls = []
  const face = {
    hooks: { changesSummary: source({}), changesDiff: source({}), showCodeDiff: source(false), presentedOpen: source({}) },
    loadChangesSummary: (...args) => { calls.push(['summary', ...args]) },
    loadChangesDiff: (...args) => { calls.push(['diff', ...args]) },
    openChangesReview: (...args) => { calls.push(['review', ...args]) },
    ...overrides,
  }
  const entry = {
    component: () => null, options: { id: NATIVE_CHANGES_ID }, inject: () => face, locale: 'deliverables', module: NATIVE_CHANGES_ID,
  }
  return { calls, entry, face }
}

/** A slot registry that lists `entries` for the turn tail. */
const registry = (...entries) => ({ entriesOfSlot: name => name === TURN_TAIL_SLOT ? entries : [] })

test('the native card is found by id and read once per registration', () => {
  const { entry } = nativeEntry()
  const slots = registry({ component: () => null, options: { id: 'other' } }, entry)
  const found = nativeChangesEntry(slots)
  assert.equal(found.component, entry.component)
  assert.equal(found.locale, 'deliverables')
  assert.equal(nativeChangesEntry(slots), found, 'renders can memoize on the entry')
  assert.notEqual(nativeChangesFace(found, 's'), null)
  assert.notEqual(nativeChangesEntry(registry({ ...entry, component: { $$typeof: Symbol('memo') } })), null)
})

test('an absent or differently shaped native card is refused', () => {
  const { entry } = nativeEntry()
  assert.equal(nativeChangesEntry({}), null, 'a registry without the reader')
  assert.equal(nativeChangesEntry(registry()), null)
  assert.equal(nativeChangesEntry(registry({ ...entry, inject: undefined })), null)
  assert.equal(nativeChangesEntry(registry({ ...entry, component: 'div' })), null)
  const { hooks } = nativeEntry().face
  for (const overrides of [
    { hooks: undefined },
    { hooks: { ...hooks, changesSummary: undefined } },
    { hooks: { changesDiff: hooks.changesDiff } },
    { hooks: { ...hooks, showCodeDiff: () => true } },
    { loadChangesDiff: undefined },
    { openChangesReview: undefined },
  ]) {
    assert.equal(nativeChangesFace(nativeChangesEntry(registry(nativeEntry(overrides).entry)), 's'), null)
  }
})

test('the card sees only the outside files, with their own totals and a stable identity', () => {
  const { face } = nativeEntry()
  const view = groupChangesFace(face, outside)
  const url = summaryUrl('s 1', 7)
  const read = () => view.hooks.changesSummary.getSnapshot()[url]
  assert.equal(read(), undefined)
  for (const state of ['loading', 'missing']) {
    face.hooks.changesSummary.value = { [url]: state }
    assert.equal(read(), state)
  }
  face.hooks.changesSummary.value = { [url]: recorded }
  const narrowed = read()
  assert.deepEqual(narrowed, {
    turn: 3, cwd: '/ws', total: 2, added: 6, deleted: 4, files: [recorded.files[1], recorded.files[3]],
  })
  face.hooks.changesSummary.value = { [url]: recorded, other: 'loading' }
  assert.equal(read(), narrowed, 'an unrelated store update keeps the summary')
  assert.equal(recorded.files.length, 4, 'the shared summary is not modified')
  assert.equal(view.hooks.showCodeDiff.getSnapshot(), true)
})

test('previews and the review tab address the recorded position of a row', () => {
  const { calls, face } = nativeEntry()
  const view = groupChangesFace(face, outside)
  const diff = { rows: [] }
  face.hooks.changesDiff.value = { [diffUrl('s 1', 7, 1)]: 'loading', [diffUrl('s 1', 7, 3)]: diff }
  const diffs = view.hooks.changesDiff.getSnapshot()
  assert.equal(diffs[diffUrl('s 1', 7, 0)], 'loading')
  assert.equal(diffs[diffUrl('s 1', 7, 1)], diff)
  view.loadChangesDiff('s 1', 7, 1)
  view.openChangesReview({ sessionId: 's 1', seq: 7, turn: 3 }, 0)
  view.loadChangesSummary('s 1', 7)
  assert.deepEqual(calls, [
    ['diff', 's 1', 7, 3],
    ['review', { sessionId: 's 1', seq: 7, turn: 3 }, 1],
    ['summary', 's 1', 7],
  ])
})

test('the card reads the change announcement and no deliveries', () => {
  const turn = { turn: 3, data: { get: () => ({ presented: [{ path: 'report.md' }], changes: { seq: 1 } }) } }
  const view = changesTurn(turn, 7)
  assert.equal(view.turn, 3)
  assert.deepEqual(view.data.get('deliverables'), { produced: [], changes: { seq: 7 } })
  assert.equal(view.data.get('vcs-changes'), undefined)
})
