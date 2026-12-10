import { describe, expect, it } from 'vitest'

import { firstEmoji, matchesEveryWord, stickerEmojiCategories } from './sticker-catalog.js'

describe('firstEmoji', () => {
    it('keeps the first emoji, joined sequences, flags and keycaps included', () => {
        expect(firstEmoji(' 👩‍💻 and more')).toBe('👩‍💻')
        expect(firstEmoji('🇫🇷')).toBe('🇫🇷')
        expect(firstEmoji('🦊🦊')).toBe('🦊')
        expect(firstEmoji('❤️ love')).toBe('❤️')
        expect(firstEmoji('1️⃣')).toBe('1️⃣')
        expect(firstEmoji('🫱🏻‍🫲🏿')).toBe('🫱🏻‍🫲🏿')
    })

    it('refuses text that does not start with an emoji', () => {
        expect(firstEmoji('ab')).toBeNull()
        expect(firstEmoji('a🦊')).toBeNull()
        expect(firstEmoji('1')).toBeNull()
        expect(firstEmoji('   ')).toBeNull()
    })
})

describe('matchesEveryWord', () => {
    it('finds an entry when every word of the query is in it', () => {
        expect(matchesEveryWord('chart bar trend up', 'trend chart')).toBe(true)
        expect(matchesEveryWord('chart bar trend up', 'chart pie')).toBe(false)
        expect(matchesEveryWord('rocket', ' ROCK ')).toBe(true)
    })
})

describe('stickerEmojiCategories', () => {
    it('sorts emoji into categories by their order, without the skin tones nor the newest', () => {
        const categories = stickerEmojiCategories([
            { emoji: '🚀', label: 'rocket', tags: ['space'], group: 5, order: 2, version: 1 },
            { emoji: '✈️', label: 'airplane', group: 5, order: 1, version: 1 },
            { emoji: '🏻', label: 'light skin tone', group: 2, order: 3, version: 1 },
            { emoji: '🫨', label: 'shaking face', group: 0, order: 4, version: 16 },
        ])
        expect(categories.find(category => category.id === 'travel')?.emoji).toEqual([
            { emoji: '✈️', label: 'airplane', words: 'airplane' },
            { emoji: '🚀', label: 'rocket', words: 'rocket space' },
        ])
        expect(categories.flatMap(category => category.emoji)).toHaveLength(2)
    })
})
