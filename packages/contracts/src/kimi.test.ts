import { describe, expect, it } from 'vitest'
import { bareKimiModel, kimiCliModel, kimiModelFromCli, kimiTakesEffort } from './kimi.js'
import { reasoningEffortsOf } from './reasoning-effort.js'
import { describeSubscriptionLimit } from './chat-error-copy.js'
import { modelContextWindow, modelLabel } from './models.js'

describe('Kimi model ids', () => {
    it('writes the CLI id and reads it back', () => {
        expect(kimiCliModel('kimi/k3.1-pro')).toBe('kimi-code/k3.1-pro')
        expect(kimiCliModel('kimi-code/k3.1-pro')).toBe('kimi-code/k3.1-pro')
        expect(kimiModelFromCli('kimi-code/kimi-for-coding')).toBe('kimi/kimi-for-coding')
        expect(bareKimiModel('kimi/kimi-for-coding-highspeed')).toBe('kimi-for-coding-highspeed')
    })

    it('gives every model low, high and max but K2.7 HighSpeed', () => {
        expect(kimiTakesEffort('kimi/k3.1-pro-highspeed')).toBe(true)
        expect(reasoningEffortsOf('kimi', 'kimi/kimi-for-coding')).toEqual(['low', 'high', 'max'])
        expect(reasoningEffortsOf('kimi', 'kimi/kimi-for-coding-highspeed')).toEqual([])
    })

    it('keeps the window under the smallest a tier serves', () => {
        expect(modelContextWindow('kimi/k3.1-pro', 'kimi')).toBe(240_000)
        expect(modelLabel('kimi/kimi-for-coding')).toBe('Kimi K2.8')
    })

    it('reads a weekly window of a legacy plan', () => {
        expect(describeSubscriptionLimit('Kimi Code limit reached: weekly window · resets Dec 21, 9:00 AM UTC')).toEqual({ plan: 'kimi', scope: 'weekly', resetsAt: 'Dec 21, 9:00 AM UTC' })
    })
})
