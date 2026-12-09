import { describe, expect, it } from 'vitest'

import { MODEL_PINS_MAX, normalizeModelPins, withModelPin } from './connection.js'

const OPUS = { connectionId: 'claude-1', model: 'claude-opus-5-5' }
const OPUS_TEAM = { connectionId: 'claude-2', model: 'claude-opus-5-5' }
const GPT = { connectionId: 'codex-1', model: 'gpt-6' }

describe('the models a member pins', () => {
    it('reads the column leniently, once per connection and model', () => {
        expect(normalizeModelPins(null)).toEqual([])
        expect(normalizeModelPins({ connectionId: 'x' })).toEqual([])
        expect(normalizeModelPins([OPUS, 'opus', { connectionId: 'claude-1' }, { ...OPUS, extra: true }, OPUS_TEAM])).toEqual([OPUS, OPUS_TEAM])
    })

    it('adds a pin last and keeps the order of the others', () => {
        expect(withModelPin([OPUS], { ...GPT, pinned: true })).toEqual([OPUS, GPT])
        expect(withModelPin([OPUS, GPT], { ...OPUS, pinned: true })).toEqual([OPUS, GPT])
    })

    it('tells two subscriptions of one provider apart', () => {
        expect(withModelPin([OPUS], { ...OPUS_TEAM, pinned: true })).toEqual([OPUS, OPUS_TEAM])
        expect(withModelPin([OPUS, OPUS_TEAM], { ...OPUS, pinned: false })).toEqual([OPUS_TEAM])
    })

    it('leaves the list as it is past the limit', () => {
        const full = Array.from({ length: MODEL_PINS_MAX }, (_, index) => ({ connectionId: 'c', model: `m-${index}` }))
        expect(withModelPin(full, { ...GPT, pinned: true })).toEqual(full)
        expect(normalizeModelPins([...full, GPT])).toEqual(full)
    })
})
