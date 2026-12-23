/**
 * Drive DSH's own changed-files card with the part of a turn that lies outside
 * the workspace.
 *
 * DSH exports neither the card nor a way to select its rows. Its turn-tail
 * registration can be read from the slot registry, though, and that component
 * receives everything it shows through injected sources. This module hands it a
 * narrowed view of those sources: the summary lists only the outside files, and
 * every row position is translated back to the recorded listing, so previews and
 * the review tab still open the right file.
 *
 * Internal shape, verified against DSH 0.3.0-rc.4
 * (`@deepseek-ai/dsh-client-ui-deliverables`, `src/client/Deliverables.tsx`).
 * {@link nativeChangesFace} checks each member it relies on; on a mismatch the
 * caller keeps the whole turn in this plugin's banner.
 */

import { isRecord } from '@miorin/repo-atelier/react'
import type { TurnSummary } from '@miorin/repo-atelier/react'

/** The slot DSH's changed-files card and this plugin's banner both contribute to. */
export const TURN_TAIL_SLOT = 'conversation.chat.turnTail'

/** Entry id and package name of DSH's changed-files and delivery cards. */
export const NATIVE_CHANGES_ID = '@deepseek-ai/dsh-client-ui-deliverables'

/** Turn Location key, and locale namespace, those cards read. */
const NATIVE_CHANGES_KEY = 'deliverables'

/** The recorded files outside the workspace, with their line totals. */
export type OutsideChanges = NonNullable<TurnSummary['outside']>

/** An observable value, as DSH hands it to a registration's `hooks`. */
export interface Source<T = unknown> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

/** The registration fields this module reads. */
export interface NativeChangesEntry {
  readonly component: unknown
  readonly inject: (sessionId: string) => unknown
  readonly locale: string
  /** Package that owns the registration; DSH scopes isolated stylesheets by it. */
  readonly module: string
}

/** The injected members this module narrows; the others pass through unread. */
export interface NativeChangesFace {
  readonly hooks: Readonly<Record<string, Source>> & {
    readonly changesSummary: Source<Readonly<Record<string, unknown>>>
    readonly changesDiff: Source<Readonly<Record<string, unknown>>>
  }
  readonly loadChangesDiff: (sessionId: string, seq: number, index: number) => unknown
  readonly openChangesReview: (coordinates: unknown, index: number) => unknown
  readonly [member: string]: unknown
}

/** Whether a value can be observed through `getSnapshot` and `subscribe`. */
function isSource(value: unknown): value is Source {
  return isRecord(value) && typeof value.getSnapshot === 'function' && typeof value.subscribe === 'function'
}

/** Whether a value can be rendered as a React component, plain or wrapped. */
function isComponent(value: unknown): boolean {
  return typeof value === 'function' || (typeof value === 'object' && value !== null)
}

/** One reading per registration, so callers can memoize on the entry's identity. */
const readEntries = new WeakMap<object, NativeChangesEntry>()

/** Find DSH's changed-files registration, or null when it is absent or shaped differently. */
export function nativeChangesEntry(slots: { entriesOfSlot?(name: string): readonly unknown[] }): NativeChangesEntry | null {
  const entry = slots.entriesOfSlot?.(TURN_TAIL_SLOT)
    .find(candidate => isRecord(candidate) && isRecord(candidate.options) && candidate.options.id === NATIVE_CHANGES_ID)
  if (!isRecord(entry) || !isComponent(entry.component) || typeof entry.inject !== 'function') return null
  const known = readEntries.get(entry)
  if (known !== undefined) return known
  const read: NativeChangesEntry = {
    component: entry.component,
    inject: entry.inject as NativeChangesEntry['inject'],
    locale: typeof entry.locale === 'string' ? entry.locale : NATIVE_CHANGES_KEY,
    module: typeof entry.module === 'string' ? entry.module : NATIVE_CHANGES_ID,
  }
  readEntries.set(entry, read)
  return read
}

/** Read the card's injected members, or null when one this module narrows is missing. */
export function nativeChangesFace(entry: NativeChangesEntry, sessionId: string): NativeChangesFace | null {
  const face = entry.inject(sessionId)
  if (!isRecord(face) || !isRecord(face.hooks) || !Object.values(face.hooks).every(isSource)) return null
  if (!isSource(face.hooks.changesSummary) || !isSource(face.hooks.changesDiff)) return null
  if (typeof face.loadChangesDiff !== 'function' || typeof face.openChangesReview !== 'function') return null
  return face as unknown as NativeChangesFace
}

/** View a keyed snapshot through `read`, keeping one view per snapshot. */
function keyedView(
  source: Source<Readonly<Record<string, unknown>>>,
  read: (snapshot: Readonly<Record<string, unknown>>, key: string) => unknown,
): Source<Readonly<Record<string, unknown>>> {
  const views = new WeakMap<object, Readonly<Record<string, unknown>>>()
  return {
    subscribe: listener => source.subscribe(listener),
    getSnapshot() {
      const snapshot = source.getSnapshot()
      let view = views.get(snapshot)
      if (view === undefined) {
        view = new Proxy<Record<string, unknown>>({}, {
          get: (_target, key) => typeof key === 'string' ? read(snapshot, key) : undefined,
        })
        views.set(snapshot, view)
      }
      return view
    },
  }
}

/** Replace the `index` parameter of a comparison URL, which DSH uses as the comparison's key. */
function withIndex(url: string, translate: (index: number) => number): string {
  const [path, query = ''] = url.split('?', 2)
  const params = new URLSearchParams(query)
  params.set('index', String(translate(Number(params.get('index')))))
  return `${path}?${params}`
}

/** Narrow the card's sources and actions to the outside files of one turn. */
export function outsideChangesFace(face: NativeChangesFace, outside: OutsideChanges): NativeChangesFace {
  const recorded = (index: number) => outside.files[index] ?? index
  // The card compares summaries by identity, so one recorded summary keeps one narrowed value.
  const narrowed = new WeakMap<object, unknown>()
  const narrow = (summary: unknown): unknown => {
    // `loading` and `missing` states pass through as the card's own.
    if (!isRecord(summary) || !Array.isArray(summary.files)) return summary
    const known = narrowed.get(summary)
    if (known !== undefined) return known
    const { files } = summary
    const next = {
      ...summary,
      files: outside.files.map(index => files[index]),
      total: outside.files.length,
      added: outside.added,
      deleted: outside.deleted,
    }
    narrowed.set(summary, next)
    return next
  }
  return {
    ...face,
    hooks: {
      ...face.hooks,
      changesSummary: keyedView(face.hooks.changesSummary, (snapshot, key) => narrow(snapshot[key])),
      changesDiff: keyedView(face.hooks.changesDiff, (snapshot, key) => snapshot[withIndex(key, recorded)]),
      // The banner shows whether or not DSH's developer tools are on; its lower half follows the banner.
      showCodeDiff: { getSnapshot: () => true, subscribe: () => () => {} },
    },
    loadChangesDiff: (sessionId, seq, index) => face.loadChangesDiff(sessionId, seq, recorded(index)),
    openChangesReview: (coordinates, index) => face.openChangesReview(coordinates, recorded(index)),
  }
}

/**
 * The Turn Location the card reads, with this turn's change announcement and no
 * deliveries: DSH's own registration keeps rendering the `present` cards.
 */
export function outsideTurn<T extends object>(turn: T, seq: number): T {
  const value = { produced: [], changes: { seq } }
  return { ...turn, data: { get: (key: string) => key === NATIVE_CHANGES_KEY ? value : undefined } }
}
