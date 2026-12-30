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
})
