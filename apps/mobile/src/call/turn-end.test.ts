import { HANGING_SILENCE_MS, lastActivityAt, lettersOf, QUESTION_SILENCE_MS, sendsEarly, silenceAfter, TURN_SILENCE_MS, VOICE_HOLD_MAX_MS, wordsOf } from './turn-end'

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

    it('never ends on a single word, a cough the recognizer read as speech', () => {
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
        expect(wordsOf('今天天气怎么样？')).toHaveLength(7)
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
