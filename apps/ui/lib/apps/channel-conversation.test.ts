import { describe, expect, it } from 'vitest'
import { clip, frameAttribute } from './channel-conversation'

describe('what the chat apps write', () => {
    it('cuts a text to the limit, the ellipsis included', () => {
        expect(clip('abcde', 5)).toBe('abcde')
        expect(clip('abcdef', 5)).toBe('abcd…')
        expect(clip('abc  def', 5)).toBe('abc …')
    })

    it('leaves a value nothing to close its attribute or its tag with', () => {
        expect(frameAttribute('A "B" <c> & d\r\ne')).toBe('A  B   c    d  e')
        expect(frameAttribute('x'.repeat(300))).toHaveLength(200)
    })
})
