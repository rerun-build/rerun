import { medianReplyMs } from './timing'

describe('the median wait of a call', () => {
    it('is the middle of the answers heard', () => {
        expect(medianReplyMs([{ turn: 1, replyMs: 900 }, { turn: 2, replyMs: 600 }, { turn: 3, replyMs: 2400 }])).toBe(900)
        expect(medianReplyMs([{ turn: 1, replyMs: 600 }, { turn: 2, replyMs: 1000 }])).toBe(800)
    })

    it('leaves out the turns cut short, and is null with none heard', () => {
        expect(medianReplyMs([{ turn: 1, replyMs: null }, { turn: 2, replyMs: 700 }])).toBe(700)
        expect(medianReplyMs([{ turn: 1, replyMs: null }])).toBeNull()
        expect(medianReplyMs([])).toBeNull()
    })
})
