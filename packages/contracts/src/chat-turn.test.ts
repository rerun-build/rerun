import { describe, expect, it } from 'vitest'

import { withoutLastTurn } from './chat-turn.js'

const message = (role: string, text: string) => ({ role, text })

describe('withoutLastTurn', () => {
    it('drops the message a refused send left, and what came after it', () => {
        const kept = [message('user', 'first'), message('assistant', 'answer')]
        expect(withoutLastTurn([...kept, message('user', 'refused'), message('assistant', '')])).toEqual(kept)
        expect(withoutLastTurn([message('assistant', 'hello')])).toEqual([message('assistant', 'hello')])
    })
})
