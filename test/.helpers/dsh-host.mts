/**
 * Engine entry points over DSH-shaped fake contexts, adapted the way the
 * plugin's Host half adapts its real context.
 */

import {
  createDshHost,
  createHandlers as createEngineHandlers,
  createTurnTracker as createDshTurnTracker,
  dshTurns,
} from '../../index.js'

/** Route handlers over one fake context; `turnTracker` supplies recorded turn heads. */
export function createHandlers(ctx: any, { turnTracker, ...options }: any = {}) {
  return createEngineHandlers({ ...createDshHost(ctx), turns: dshTurns(ctx, turnTracker) }, options)
}

/** The plugin's turn tracker over one fake context. */
export function createTurnTracker(ctx: any, options?: any) {
  return createDshTurnTracker(ctx, createDshHost(ctx), options)
}
