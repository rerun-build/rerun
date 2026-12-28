import { describe, expect, it } from 'vitest'

import { speakablePieces, spokenText, takeSentences, spokenWordsOf } from './speech-chunks.js'

describe('takeSentences', () => {
    it('hands over a sentence once a space follows its terminator', () => {
        expect(takeSentences('Hello there. How are', 0)).toEqual({ sentences: ['Hello there.'], next: 12 })
    })

    it('keeps a terminator at the end of the text for the next read', () => {
        expect(takeSentences('It costs 3.', 0)).toEqual({ sentences: [], next: 0 })
        expect(takeSentences('It costs 3.5 euros. ', 0).sentences).toEqual(['It costs 3.5 euros.'])
    })

    it('goes on from where the last read stopped', () => {
        const text = 'One. Two! Three? Four'
        const first = takeSentences(text.slice(0, 8), 0)
        expect(first.sentences).toEqual(['One.'])
        expect(takeSentences(text, first.next).sentences).toEqual(['Two!', 'Three?'])
    })

    it('keeps a run of terminators with its sentence', () => {
        expect(takeSentences('Hmm... ok?! Next', 0).sentences).toEqual(['Hmm...', 'ok?!'])
    })

    it('ends a sentence on a line break', () => {
        expect(takeSentences('Let me check\nDone', 0).sentences).toEqual(['Let me check'])
    })

    it('stops the first sentence at a clause when asked to speak early', () => {
        expect(takeSentences('Oui bien sûr, je regarde ça, puis je te dis. Et', 0, true).sentences).toEqual(['Oui bien sûr', 'je regarde ça, puis je te dis.'])
    })

    it('does not speak early on a word or two', () => {
        expect(takeSentences('Salut, ça va très bien. Et', 0, true).sentences).toEqual(['Salut, ça va très bien.'])
    })

    it('says the items of a list without their markers', () => {
        expect(takeSentences('1. First item\n- **Second** item\n', 0).sentences).toEqual(['First item', 'Second item'])
    })

    it('ends Chinese and Japanese sentences on their full-width marks, with no space after them', () => {
        expect(takeSentences('莎拉今天早上回复了。价格可以！还有', 0).sentences).toEqual(['莎拉今天早上回复了。', '价格可以！'])
        expect(takeSentences('サラは今朝返信しました。値段は', 0).sentences).toEqual(['サラは今朝返信しました。'])
    })

    it('speaks early at a full-width clause', () => {
        expect(takeSentences('好的，我来看看邮件，然后', 0, true).sentences).toEqual(['好的，我来看看邮件，'])
    })
})

describe('speakablePieces', () => {
    it('keeps a sentence the hub reads in one go', () => {
        expect(speakablePieces('Sarah answered this morning.')).toEqual(['Sarah answered this morning.'])
    })

    it('cuts a longer one at a space before the limit', () => {
        const pieces = speakablePieces(`${'word '.repeat(260)}end.`)
        expect(pieces.length).toBeGreaterThan(1)
        expect(pieces.every(piece => piece.length <= 600)).toBe(true)
        expect(pieces.join(' ')).toBe(`${'word '.repeat(260)}end.`)
    })

    it('cuts at the limit when nothing breaks the text', () => {
        expect(speakablePieces('报'.repeat(1300)).map(piece => piece.length)).toEqual([600, 600, 100])
    })
})

describe('spokenText', () => {
    it('keeps the words of a link and drops a bare address', () => {
        expect(spokenText('See [the report](https://example.com/r) or https://example.com now')).toBe('See the report or now')
    })

    it('drops the marks of a heading, of emphasis and of code', () => {
        expect(spokenText('## A `quick` **answer**')).toBe('A quick answer')
    })

    it('reads the cells of a table row as a list', () => {
        expect(spokenText('| Plan | Price |')).toBe('Plan, Price')
        expect(spokenText('| Name |  | Price |')).toBe('Name, Price')
        expect(spokenText('Pay 3,5 € | done')).toBe('Pay 3,5 €, done')
        expect(spokenText(' , Done ,, ')).toBe('Done')
    })

    it('is empty for a line that only draws something', () => {
        expect(spokenText('***')).toBe('')
        expect(spokenText('---')).toBe('')
        expect(spokenText('2.')).toBe('')
    })
})

describe('spokenWordsOf', () => {
    it('reads Chinese and Japanese, written without spaces, a character at a time', () => {
        expect(spokenWordsOf('今天天气怎么样？')).toHaveLength(7)
        expect(spokenWordsOf("Send the report, it's late")).toEqual(['send', 'the', 'report', "it's", 'late'])
    })
})
