import { describe, expect, it } from 'vitest'

import { contextPercentOf, contextStatsOf, contextTone, conversationTokensOf } from './context-stats.js'

const assistant = (metadata?: unknown) => ({ role: 'assistant', metadata })

describe('contextStatsOf', () => {
    it('reads the occupancy the engine captured on the latest assistant message', () => {
        const stats = contextStatsOf([assistant({ provider: 'claude', model: 'opus', usage: { inputTokens: 9, context: { usedTokens: 40, maxTokens: 200 } } }), { role: 'user' }], null, 'fallback')
        expect(stats).toMatchObject({ used: 40, max: 200, model: 'opus', provider: 'claude' })
    })

    // A Codex turn's usage adds up every call of the turn: 953k on a 272k window read as 351% (RER-443).
    it("reads a Codex turn's occupancy rather than the sum of its calls", () => {
        const usage = { inputTokens: 953_111, outputTokens: 959, totalTokens: 954_070, context: { usedTokens: 101_959, maxTokens: 272_000 } }
        const stats = contextStatsOf([assistant({ provider: 'codex', model: 'gpt-6.2-sol', usage })], null, undefined)
        expect(stats).toMatchObject({ used: 101_959, max: 272_000, provider: 'codex' })
    })

    it('hides the gauge for a claude run with no captured occupancy', () => {
        expect(contextStatsOf([assistant({ provider: 'claude', usage: { inputTokens: 900 } })], null, undefined)).toBeNull()
    })

    it('hides the gauge for a codex run with no captured occupancy', () => {
        const usage = { inputTokens: 953_111, outputTokens: 959, totalTokens: 954_070 }
        expect(contextStatsOf([assistant({ provider: 'codex', usage })], null, undefined)).toBeNull()
    })

    it('hides the gauge of a reopened codex conversation whose last run an older engine finished', () => {
        expect(contextStatsOf([assistant()], { usage: { totalTokens: 954_070 }, provider: 'codex' }, 'gpt-6.2-sol')).toBeNull()
    })

    it('approximates from the tokens of an API provider and falls back on the picked model', () => {
        const stats = contextStatsOf([assistant({ provider: 'openrouter', usage: { inputTokens: 30, outputTokens: 5 } })], null, 'picked')
        expect(stats).toMatchObject({ used: 35, max: undefined, model: 'picked' })
    })

    it('reads the window of a reopened conversation off the model its last run ran on', () => {
        const stats = contextStatsOf([assistant()], { usage: { totalTokens: 41_000 }, provider: 'custom', model: 'gpt-4o' }, undefined)
        expect(stats).toMatchObject({ used: 41_000, model: 'gpt-4o' })
        expect(contextPercentOf(stats)).toBe(32)
    })

    it('uses the seed of the last finished run when no message carries usage', () => {
        const stats = contextStatsOf([assistant(), { role: 'user' }], { usage: { totalTokens: 12 }, provider: null }, 'picked')
        expect(stats).toMatchObject({ used: 12, model: 'picked', provider: undefined })
    })

    it('answers null with neither usage nor seed', () => {
        expect(contextStatsOf([assistant()], null, undefined)).toBeNull()
    })
})

describe('conversationTokensOf', () => {
    const seed = (conversationTokens?: number) => ({ usage: { totalTokens: 10 }, provider: null, conversationTokens })

    it('reads what the runs read with the transcript spent', () => {
        expect(conversationTokensOf([assistant(), { role: 'user' }], seed(12_000))).toBe(12_000)
    })

    it('adds the turns streamed since the transcript was read', () => {
        const messages = [assistant(), { role: 'user' }, assistant({ usage: { totalTokens: 300 }, turnTokens: 4_000 }), assistant({ usage: { totalTokens: 200 }, turnTokens: 1_500 })]
        expect(conversationTokensOf(messages, seed(12_000))).toBe(17_500)
    })

    it('counts a turn still streaming only once it ends', () => {
        expect(conversationTokensOf([assistant({ usage: { totalTokens: 300 } })], seed(12_000))).toBe(12_000)
    })

    it('counts the turns of a new conversation without a seed', () => {
        expect(conversationTokensOf([assistant({ turnTokens: 800 })], null)).toBe(800)
    })

    it('counts the finished turns of a new conversation while the last one streams', () => {
        expect(conversationTokensOf([assistant({ turnTokens: 800 }), { role: 'user' }, assistant({ usage: { totalTokens: 300 } })], null)).toBe(800)
    })

    it('answers null without a seed once a reply read back carries nothing', () => {
        expect(conversationTokensOf([assistant(), { role: 'user' }, assistant({ turnTokens: 800 })], null)).toBeNull()
    })

    it('answers null when the hub could not read every run', () => {
        expect(conversationTokensOf([assistant({ turnTokens: 800 })], seed(undefined))).toBeNull()
    })

    it('answers null with neither a seed nor a finished turn', () => {
        expect(conversationTokensOf([assistant({ usage: { totalTokens: 300 } })], null)).toBeNull()
    })
})

describe('contextTone', () => {
    it('stays quiet until the context gets short, then warns, then alarms', () => {
        expect(contextTone(0.1)).toBe('muted')
        expect(contextTone(0.75)).toBe('warning')
        expect(contextTone(0.85)).toBe('destructive')
    })
})
