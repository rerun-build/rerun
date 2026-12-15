import { cutsIn } from './barge-in'

describe('cutting in', () => {
    const said = 'Yes, Sarah answered this morning. The price works for them.'

    it('takes two words of the caller', () => {
        expect(cutsIn('Wait, stop', said)).toBe(true)
        expect(cutsIn('Wait', said)).toBe(false)
    })

    it("ignores the coworker's own voice coming back through the loudspeaker", () => {
        expect(cutsIn('Sarah answered this morning', said)).toBe(false)
        expect(cutsIn('the price works', said)).toBe(false)
    })

    it('stops for words of the caller mixed with a few of the answer', () => {
        expect(cutsIn('no no I meant the other Sarah', said)).toBe(true)
    })
})
