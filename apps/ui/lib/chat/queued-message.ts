import type { KeyboardEvent } from 'react'

export { mergeQueued, queuedPreview, shouldFlush, shouldKeepQueue, type QueuedMessage } from '@rerun/contracts'

/** ⌘↵ on a Mac, Ctrl+↵ elsewhere: during a run, what is written leaves now instead of waiting. */
export function isSendNowKey(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'> & { nativeEvent: { isComposing: boolean } }): boolean {
    return event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && !event.nativeEvent.isComposing
}
