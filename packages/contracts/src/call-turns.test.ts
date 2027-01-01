import { describe, expect, it } from 'vitest'

import { cutsIn, HANGING_SILENCE_MS, isHesitation, lastActivityAt, lettersOf, medianReplyMs, QUESTION_SILENCE_MS, replyText, replyTo, sendsEarly, silenceAfter, speaksOver, TURN_SILENCE_MS, VOICE_HOLD_MAX_MS } from './call-turns.js'

const hanging = new Set(['et', 'euh', 'parce', 'que', 'and', 'uh', 'because'])

describe('the end of a turn', () => {
    it('comes sooner after a question', () => {
        expect(silenceAfter('Quel temps fait-il demain ?', hanging)).toBe(QUESTION_SILENCE_MS)
        expect(silenceAfter('What is on my calendar?', hanging)).toBe(QUESTION_SILENCE_MS)
    })

    it('waits longer on a word that calls for more', () => {
        expect(silenceAfter('Envoie le devis à Sarah et', hanging)).toBe(HANGING_SILENCE_MS)
        expect(silenceAfter('I need the report because', hanging)).toBe(HANGING_SILENCE_MS)
        expect(silenceAfter('Alors euh', hanging)).toBe(HANGING_SILENCE_MS)
    })

    it('takes a lone word as a turn, after the whole silence', () => {
        for (const word of ['Oui.', 'Non', 'Stop', 'Linear', 'demain', 'Eu.', '对', 'Да']) {
            expect(isHesitation(word, hanging)).toBe(false)
            expect(silenceAfter(word, hanging)).toBe(TURN_SILENCE_MS)
            expect(sendsEarly(word, hanging)).toBe(false)
        }
        expect(silenceAfter('Allô ?', hanging)).toBe(QUESTION_SILENCE_MS)
        expect(sendsEarly('Allô ?', hanging)).toBe(false)
    })

    it('never ends on a hesitation, with or without the words of the language', () => {
        for (const sound of ['Hmm', 'mm', 'Euh…', 'uh', 'um', 'ähm', 'Ah', '嗯', '...', '']) expect(isHesitation(sound)).toBe(true)
        expect(isHesitation('et')).toBe(false)
        expect(isHesitation('et', hanging)).toBe(true)
        expect(isHesitation('Mm-hmm')).toBe(false)
        expect(silenceAfter('Hmm', hanging)).toBe(HANGING_SILENCE_MS)
        expect(sendsEarly('Hmm', hanging)).toBe(false)
    })

    it('ends a whole sentence on the usual silence, and sends it early', () => {
        expect(silenceAfter('Send the report to Sarah', hanging)).toBe(TURN_SILENCE_MS)
        expect(sendsEarly('Send the report to Sarah', hanging)).toBe(true)
        expect(sendsEarly('Send the report to Sarah and', hanging)).toBe(false)
    })

    it('reads Chinese and Japanese, written without spaces, a character at a time', () => {
        const unspaced = new Set(['然后', 'そして', '嗯'])
        expect(silenceAfter('今天天气怎么样？', unspaced)).toBe(QUESTION_SILENCE_MS)
        expect(sendsEarly('把报告发给莎拉', unspaced)).toBe(true)
        expect(silenceAfter('我想把报告发给莎拉然后', unspaced)).toBe(HANGING_SILENCE_MS)
        expect(silenceAfter('報告書を送って、そして', unspaced)).toBe(HANGING_SILENCE_MS)
        expect(silenceAfter('嗯', unspaced)).toBe(HANGING_SILENCE_MS)
    })

    it('counts only new letters as speech, not a capital or a comma iOS adds afterwards', () => {
        expect(lettersOf('send the report')).toBe(lettersOf('Send the report.'))
        expect(lettersOf('Bonjour, ça va ?')).toBe('bonjourçava')
    })

    it('holds the turn open while the voice is heard, never longer than the cap', () => {
        expect(lastActivityAt(1000, 1800)).toBe(1800)
        expect(lastActivityAt(1000, 9000)).toBe(1000 + VOICE_HOLD_MAX_MS)
        expect(lastActivityAt(1000, 0)).toBe(1000)
    })
})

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

describe('talking over the greeting', () => {
    it('keeps a lone word, not a hesitation nor the greeting coming back', () => {
        const said = ' Hello Sam, what do you need?'
        expect(speaksOver('Linear', said)).toBe(true)
        expect(speaksOver('Can you hear me?', said)).toBe(true)
        expect(speaksOver('Hmm', said)).toBe(false)
        expect(speaksOver('what do you need', said)).toBe(false)
    })
})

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

describe('the reply to a turn', () => {
    const asked = { role: 'user', parts: [{ type: 'text', text: 'Who answered?' }] }
    const answer = { role: 'assistant', parts: [{ type: 'text', text: 'Two of them.', state: 'done' }, { type: 'tool-search' }, { type: 'text', text: 'Sarah too', state: 'streaming' }] }

    it('is the last answer after the message the turn sent', () => {
        expect(replyTo([asked, answer], 'Who answered?')).toBe(answer)
        expect(replyTo([asked], 'Who answered?')).toBeUndefined()
    })

    it('is nothing while the stream still ends on another message', () => {
        expect(replyTo([asked, answer], 'Something else')).toBeUndefined()
    })

    it('ends a closed text part on a line of its own', () => {
        expect(replyText(answer)).toBe('Two of them.\nSarah too')
    })
})
