import { engineSlug } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { freeName } from './free-name'

describe('freeName', () => {
    it('keeps a name nobody has', () => {
        expect(freeName('Claude', ['Codex'])).toBe('Claude')
    })

    it('takes the first number left', () => {
        expect(freeName('Claude', ['Claude', 'Claude 2', 'Claude 4'])).toBe('Claude 3')
    })

    it('tells two cases apart unless asked not to', () => {
        expect(freeName('Claude', ['claude'])).toBe('Claude')
        expect(freeName('Board', ['board', 'BOARD 2'], { ignoreCase: true })).toBe('Board 3')
    })

    it('compares the names by the key asked for', () => {
        expect(freeName('iMessage', ['daily-digest'], { keyOf: engineSlug })).toBe('iMessage')
        expect(freeName('iMessage', ['imessage', 'imessage-2'], { keyOf: engineSlug })).toBe('iMessage 3')
    })
})
