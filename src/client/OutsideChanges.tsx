/**
 * The lower half of the turn-tail frame: DSH's own changed-files card, listing
 * the turn's changes outside the workspace. `outside.ts` narrows its data.
 */

import { Component, useMemo, useSyncExternalStore } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { Translate } from '@miorin/repo-atelier/react'

import { nativeChangesFace, outsideChangesFace, outsideTurn } from './outside.js'
import type { NativeChangesEntry, NativeChangesFace, OutsideChanges, Source } from './outside.js'
import type { TrackedTurn } from './turn.js'

/** A selector hook over one source, as DSH binds a registration's `hooks`. */
type SourceHook = <Selected>(selector: (value: never) => Selected) => Selected

/** Bind each source to the hook prop DSH derives from its name: `status` becomes `useStatus`. */
function boundHooks(hooks: NativeChangesFace['hooks']): Record<string, SourceHook> {
  return Object.fromEntries(Object.entries(hooks).map(([name, source]: [string, Source]) => {
    const subscribe = (listener: () => void) => source.subscribe(listener)
    const useSource: SourceHook = selector => (
      useSyncExternalStore(subscribe, () => selector(source.getSnapshot() as never))
    )
    return [`use${name.charAt(0).toUpperCase()}${name.slice(1)}`, useSource]
  }))
}

/** What the card needs besides its own injected data. */
export interface OutsideChangesCardProps {
  readonly entry: NativeChangesEntry
  readonly outside: OutsideChanges
  /** Sequence of the turn's `workspace/changes` announcement. */
  readonly seq: number
  /** The props DSH gave this plugin's entry in the same slot, passed on to the card. */
  readonly slotProps: { readonly turn: TrackedTurn; readonly sessionId: string }
  /** This plugin's translator, for the title that says where the files are. */
  readonly t: Translate
  /** The card's own translator. */
  readonly nativeT: Translate
}

/** Render DSH's changed-files card for the outside files, or throw when its face is not the known one. */
export function OutsideChangesCard({ entry, outside, seq, slotProps, t, nativeT }: OutsideChangesCardProps) {
  const { sessionId, turn } = slotProps
  const injected = useMemo(() => {
    const face = nativeChangesFace(entry, sessionId)
    if (face === null) throw new Error('dsh-repo-atelier: the DSH changed-files card has an unknown shape')
    const { hooks, ...actions } = outsideChangesFace(face, outside)
    return { ...actions, ...boundHooks(hooks) }
  }, [entry, outside, sessionId])
  const cardTurn = useMemo(() => outsideTurn(turn, seq), [seq, turn])
  const cardT = useMemo<Translate>(() => (key, params) => {
    if (key === 'changes.title') return t('turn.outsideFiles', params)
    if (key === 'changes.singleTitle') return t('turn.outsideFile', params)
    return nativeT(key, params)
  }, [nativeT, t])
  const Card = entry.component as ComponentType<Record<string, unknown>>
  return (
    <div className="vcs-turn-outside" data-plugin={entry.module}>
      <Card {...slotProps} {...injected} turn={cardTurn} t={cardT} renderSlot={() => null} />
    </div>
  )
}

/** The complete banner to fall back to, and the split frame to try. */
export interface OutsideChangesBoundaryProps {
  readonly fallback: ReactNode
  readonly children: ReactNode
}

/**
 * Show the whole turn in the banner when DSH's card fails. An error that left
 * this entry would make DSH retire it, and the banner with it.
 */
export class OutsideChangesBoundary extends Component<OutsideChangesBoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: unknown): void {
    console.warn('dsh-repo-atelier: changes outside the workspace stay in the banner', error)
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
