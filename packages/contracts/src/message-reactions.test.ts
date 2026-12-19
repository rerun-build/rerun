import { describe, expect, it } from 'vitest'

import { isReactionEmoji, withConversationReactions } from './message-reactions.js'

describe('isReactionEmoji', () => {
    it('takes every emoji the picker offers, a flag, a keycap or a joined family included', () => {
        for (const emoji of ['👍', '❤️', '🇫🇷', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '#️⃣', '7️⃣', 'ℹ️', '👩🏽‍💻', '🧑🏻‍🤝‍🧑🏼', '❤️‍🔥', '🏳️‍🌈']) expect(isReactionEmoji(emoji), emoji).toBe(true)
    })

    it('refuses text, a bare digit, a space and two emojis', () => {
        for (const text of ['', 'lol', '7', ' ', '👍 ', '👍👍', '👍a']) expect(isReactionEmoji(text), text).toBe(false)
    })
})

describe('withConversationReactions', () => {
    const message = (id: string, reactions?: { emoji: string; memberIds: string[] }[]) => ({ id, metadata: { createdAt: 'then', ...(reactions && { reactions }) } })

    it('sets, changes and takes back the reactions of the messages held, and leaves the others as they are', () => {
        const unchanged = message('engine-c', [{ emoji: '🔥', memberIds: ['ana'] }])
        const streaming = message('stream-1', [{ emoji: '👍', memberIds: ['ana'] }])
        const held = [message('engine-a'), message('engine-b', [{ emoji: '👍', memberIds: ['ana'] }]), unchanged, streaming]
        const next = withConversationReactions(held, { 'engine-a': [{ emoji: '🎉', memberIds: ['ben'] }], 'engine-c': [{ emoji: '🔥', memberIds: ['ana'] }] })
        expect(next[0].metadata).toEqual({ createdAt: 'then', reactions: [{ emoji: '🎉', memberIds: ['ben'] }] })
        expect(next[1].metadata).toEqual({ createdAt: 'then' })
        expect(next[2]).toBe(unchanged)
        expect(next[3]).toBe(streaming)
    })
})
