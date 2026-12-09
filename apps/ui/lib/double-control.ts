import type { DoubleTapKey } from '@rerun/contracts'

type PageKey = Pick<KeyboardEvent, 'type' | 'key' | 'repeat' | 'shiftKey' | 'altKey' | 'metaKey'>

// What a keydown or keyup of the page tells the Ctrl Ctrl detector of `@rerun/contracts`. Null for
// what it must not see: a held key repeating, another key released, Chrome autofill's keys without
// a key.
export function doubleControlKey(event: PageKey): DoubleTapKey | null {
    if (!event.key || event.repeat) return null
    if (event.type === 'keyup') return event.key === 'Control' ? 'up' : null
    const alone = event.key === 'Control' && !event.shiftKey && !event.altKey && !event.metaKey
    return alone ? 'down' : 'other'
}
