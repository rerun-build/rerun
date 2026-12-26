import { NativeModule, requireOptionalNativeModule } from 'expo'
import { useSyncExternalStore } from 'react'

import type { WatchSnapshot } from './watch-props'

// The last thing said to the Chief of Staff from the watch, and what it answered.
export type WatchChief = { said: string | null; reply: string | null }

export const NO_CHIEF_EXCHANGE: WatchChief = { said: null, reply: null }

// What the watch asks the phone to do, as watch/WatchLink.swift sends it. `id` names the request, for its
// outcome to find it again. `workspaceId`: the one of the crew the watch shows, or the push's when the answer
// came from a notification's button.
export type WatchAnswerRequest = { kind: 'answer'; id: string; sessionId: string; action: 'approve' | 'deny' | 'reply'; toolCallId?: string; text?: string; workspaceId?: number }
// A message dictated to the Chief of Staff, in the workspace of the crew the watch shows.
export type WatchChiefRequest = { kind: 'chief'; id: string; text: string; workspaceId?: number }
export type WatchRequest = WatchAnswerRequest | WatchChiefRequest

// `answered`: someone answered elsewhere first, the watch lets the request go.
export type WatchOutcome = { kind: 'outcome'; id: string; sessionId: string; status: 'sent' | 'failed' | 'answered'; receipt: string }
// `thinking`: its answer outlasted the wait and comes in its notification. No `reply` key without one: the
// watch session carries no null.
export type WatchChiefOutcome = { kind: 'chief'; id: string; status: 'answered' | 'thinking' | 'failed'; said: string; reply?: string; receipt: string }

declare class WatchLinkModule extends NativeModule<{ onRequest: (request: WatchRequest) => void; onStateChange: () => void }> {
    isInstalled(): boolean
    updateSnapshot(json: string, faces: Record<string, string>): void
    respond(outcome: WatchOutcome | WatchChiefOutcome): void
}

// Only in an iPhone binary built with it (modules/watch-link): elsewhere there is no watch to talk to.
const WatchLink = requireOptionalNativeModule<WatchLinkModule>('WatchLink')

// A paired watch with the app on it: without one, nothing is read nor drawn for it.
export const watchInstalled = () => WatchLink?.isInstalled() ?? false

function subscribeToWatchState(onChange: () => void): () => void {
    if (!WatchLink) return () => {}
    const subscription = WatchLink.addListener('onStateChange', onChange)
    return () => subscription.remove()
}

export function useWatchInstalled(): boolean {
    return useSyncExternalStore(subscribeToWatchState, watchInstalled)
}

// `faces`: where the phone keeps each face the snapshot names, sent to the watch the first time.
export function sendWatchSnapshot(snapshot: WatchSnapshot, faces: Record<string, string>): void {
    WatchLink?.updateSnapshot(JSON.stringify(snapshot), faces)
}

export function sendEmptyWatchSnapshot(): void {
    WatchLink?.updateSnapshot('', {})
}

// The requests the watch sent, the ones that came before anything listened included.
export function addWatchRequestListener(listener: (request: WatchRequest) => void): () => void {
    if (!WatchLink) return () => {}
    const subscription = WatchLink.addListener('onRequest', listener)
    return () => subscription.remove()
}

export function respondToWatch(outcome: WatchOutcome | WatchChiefOutcome): void {
    WatchLink?.respond(outcome)
}
