import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { armCreditLatch, armPlanLimitLatch, clearPlanLimitLatch, isPlanLimitLatched, forgetPlanLimits, planLimitLatchEndsAt, planLimitWindowsFromAgy, planLimitWindowsFromClaude, planLimitWindowsFromCodex, planLimitWindowsFromGrok, readPlanLimits, recordPlanLimits, spentPlanWindow } from './plan-limits.js'

describe('planLimitWindowsFromClaude', () => {
    it('reads the session, weekly and per-model windows', () => {
        const windows = planLimitWindowsFromClaude({
            rate_limits: {
                five_hour: { utilization: 42, resets_at: '2026-10-05T15:00:00Z' },
                seven_day: { utilization: 71, resets_at: '2026-10-09T08:00:00Z' },
                seven_day_opus: { utilization: 12, resets_at: null },
                seven_day_sonnet: null,
            },
        })
        expect(windows).toEqual([
            { kind: 'session', label: null, usedPercent: 42, resetsAt: '2026-10-05T15:00:00Z' },
            { kind: 'weekly', label: null, usedPercent: 71, resetsAt: '2026-10-09T08:00:00Z' },
            { kind: 'model', label: 'Opus', usedPercent: 12, resetsAt: null },
        ])
    })

    it('prefers model_scoped over the fixed per-model fields naming the same buckets', () => {
        const windows = planLimitWindowsFromClaude({
            rate_limits: {
                seven_day_opus: { utilization: 12, resets_at: null },
                model_scoped: [{ display_name: 'Fable', utilization: 30, resets_at: '2026-10-09T08:00:00Z' }],
            },
        })
        expect(windows).toEqual([{ kind: 'model', label: 'Fable', usedPercent: 30, resetsAt: '2026-10-09T08:00:00Z' }])
    })

    it('reads nothing off a session where plan limits do not apply', () => {
        expect(planLimitWindowsFromClaude({ rate_limits: null })).toEqual([])
        expect(planLimitWindowsFromClaude(undefined)).toEqual([])
        expect(planLimitWindowsFromClaude({ rate_limits: { five_hour: { utilization: null, resets_at: null } } })).toEqual([])
    })
})

describe('planLimitWindowsFromCodex', () => {
    it('names a window after its duration, whichever slot reports it', () => {
        const weeklyOnly = planLimitWindowsFromCodex({ rateLimits: { primary: { usedPercent: 20, windowDurationMins: 10080, resetsAt: 1791580463 }, secondary: null } })
        expect(weeklyOnly).toEqual([{ kind: 'weekly', label: null, usedPercent: 20, resetsAt: '2026-10-09T21:14:23.000Z' }])

        const both = planLimitWindowsFromCodex({
            rateLimits: { primary: { usedPercent: 5, windowDurationMins: 300, resetsAt: null }, secondary: { usedPercent: 60, windowDurationMins: 10080, resetsAt: null } },
        })
        expect(both.map(w => w.kind)).toEqual(['session', 'weekly'])
    })

    it("names a ChatGPT Go plan's single 30-day window monthly", () => {
        const go = planLimitWindowsFromCodex({ rateLimits: { primary: { usedPercent: 28, windowDurationMins: 43200, resetsAt: 1799644933 }, secondary: null } })
        expect(go).toEqual([{ kind: 'monthly', label: null, usedPercent: 28, resetsAt: '2027-01-11T05:22:13.000Z' }])
    })

    it('falls back on the slot when the duration is missing', () => {
        const windows = planLimitWindowsFromCodex({ rateLimits: { primary: { usedPercent: 5 }, secondary: { usedPercent: 60 } } })
        expect(windows.map(w => w.kind)).toEqual(['session', 'weekly'])
    })

    it('reads nothing off a failed read', () => {
        expect(planLimitWindowsFromCodex(null)).toEqual([])
        expect(planLimitWindowsFromCodex({ rateLimits: null })).toEqual([])
    })
})

describe('plan limits store', () => {
    it('keeps the last reading when a later one comes back empty', () => {
        recordPlanLimits('c1', [{ kind: 'session', label: null, usedPercent: 10, resetsAt: null }])
        recordPlanLimits('c1', [])
        expect(readPlanLimits('c1')?.windows).toHaveLength(1)
        forgetPlanLimits('c1')
        expect(readPlanLimits('c1')).toBeNull()
    })
})

describe('plan limit latch', () => {
    const now = Date.parse('2026-11-04T15:00:00Z')

    it('holds the connection until the spent window resets', () => {
        recordPlanLimits('spent', [{ kind: 'session', label: null, usedPercent: 100, resetsAt: '2026-11-04T18:00:00Z' }])
        armPlanLimitLatch('spent', now)
        expect(isPlanLimitLatched('spent', Date.parse('2026-11-04T17:59:00Z'))).toBe(true)
        expect(isPlanLimitLatched('spent', Date.parse('2026-11-04T18:00:00Z'))).toBe(false)
        expect(isPlanLimitLatched('another', now)).toBe(false)
        clearPlanLimitLatch('spent')
        forgetPlanLimits('spent')
    })

    // Claude reads its usage when a run ends well, so a refused run leaves the reading under 100%.
    it('holds for half an hour when no reading says when the limit resets', () => {
        recordPlanLimits('stale', [{ kind: 'session', label: null, usedPercent: 97, resetsAt: '2026-11-04T18:00:00Z' }])
        armPlanLimitLatch('stale', now)
        expect(isPlanLimitLatched('stale', now + 29 * 60_000)).toBe(true)
        expect(isPlanLimitLatched('stale', now + 30 * 60_000)).toBe(false)

        recordPlanLimits('stale', [{ kind: 'session', label: null, usedPercent: 100, resetsAt: '2026-11-04T14:00:00Z' }])
        armPlanLimitLatch('stale', now)
        expect(isPlanLimitLatched('stale', now + 29 * 60_000)).toBe(true)
        forgetPlanLimits('stale')
    })

    // Codex refreshes its windows during the run's teardown, after the refusal armed the hold.
    it('picks up the reset time a reading records after the hold is armed', () => {
        recordPlanLimits('late', [{ kind: 'weekly', label: null, usedPercent: 97, resetsAt: '2026-11-07T15:00:00Z' }])
        armPlanLimitLatch('late', now)
        recordPlanLimits('late', [{ kind: 'weekly', label: null, usedPercent: 100, resetsAt: '2026-11-07T15:00:00Z' }])
        expect(isPlanLimitLatched('late', now + 31 * 60_000)).toBe(true)
        expect(isPlanLimitLatched('late', Date.parse('2026-11-07T14:59:00Z'))).toBe(true)
        expect(isPlanLimitLatched('late', Date.parse('2026-11-07T15:00:00Z'))).toBe(false)
        clearPlanLimitLatch('late')
        forgetPlanLimits('late')
    })

    it('keeps the probe as the floor when a later reading no longer says spent', () => {
        recordPlanLimits('eased', [{ kind: 'session', label: null, usedPercent: 100, resetsAt: '2026-11-04T18:00:00Z' }])
        armPlanLimitLatch('eased', now)
        recordPlanLimits('eased', [{ kind: 'session', label: null, usedPercent: 40, resetsAt: '2026-11-04T18:00:00Z' }])
        expect(isPlanLimitLatched('eased', now + 29 * 60_000)).toBe(true)
        expect(isPlanLimitLatched('eased', now + 30 * 60_000)).toBe(false)
        clearPlanLimitLatch('eased')
        forgetPlanLimits('eased')
    })

    it('lifts the hold when cleared', () => {
        armPlanLimitLatch('cleared', now)
        clearPlanLimitLatch('cleared')
        expect(isPlanLimitLatched('cleared', now)).toBe(false)
    })
})

// `/billing?format=credits` as the proxy answered a paid Grok account on 2026-11-26, nothing spent yet.
describe('planLimitWindowsFromGrok', () => {
    const period = { type: 'USAGE_PERIOD_TYPE_WEEKLY', start: '2026-11-23T14:53:50.529+00:00', end: '2026-11-30T14:53:50.529+00:00' }
    const answer = (config: Record<string, unknown>) => ({ config: { isUnifiedBillingUser: true, prepaidBalance: { val: 0 }, billingPeriodStart: period.start, billingPeriodEnd: period.end, ...config } })

    it('reads a period with nothing spent as 0%, which the proxy says by leaving the share out', () => {
        expect(planLimitWindowsFromGrok(answer({ currentPeriod: period }))).toEqual([{ kind: 'weekly', label: null, usedPercent: 0, resetsAt: '2026-11-30T14:53:50.529Z' }])
    })

    it('reads the share of the week spent', () => {
        expect(planLimitWindowsFromGrok(answer({ currentPeriod: period, creditUsagePercent: 100 }))[0]).toMatchObject({ kind: 'weekly', usedPercent: 100 })
        expect(planLimitWindowsFromGrok(answer({ currentPeriod: period, creditUsagePercent: 37.5 }))[0]!.usedPercent).toBe(37.5)
    })

    it('names a month, and a period of a type it does not know by its length', () => {
        expect(planLimitWindowsFromGrok(answer({ currentPeriod: { ...period, type: 'USAGE_PERIOD_TYPE_MONTHLY' } }))[0]!.kind).toBe('monthly')
        expect(planLimitWindowsFromGrok(answer({ currentPeriod: { ...period, type: 'USAGE_PERIOD_TYPE_NEW' } }))[0]!.kind).toBe('weekly')
    })

    it('keeps no gauge rather than a wrong one when the shape moved', () => {
        expect(planLimitWindowsFromGrok(null)).toEqual([])
        expect(planLimitWindowsFromGrok({ config: {} })).toEqual([])
        expect(planLimitWindowsFromGrok(answer({ currentPeriod: period, creditUsagePercent: '40%' }))).toEqual([])
        expect(planLimitWindowsFromGrok(answer({ currentPeriod: { type: 'USAGE_PERIOD_TYPE_NEW', start: period.start, end: '2026-11-24T00:00:00Z' } }))).toEqual([])
    })
})

// `agy usage --json` as Antigravity 1.5.32 answered it on Google AI Pro and on a Workspace account (16/12/2026).
describe('planLimitWindowsFromAgy', () => {
    const pro = JSON.parse(readFileSync(new URL('./__fixtures__/antigravity/usage-pro.json', import.meta.url), 'utf8'))
    const free = JSON.parse(readFileSync(new URL('./__fixtures__/antigravity/usage-free.json', import.meta.url), 'utf8'))

    it('reads the four windows of Google AI Pro, Claude and GPT apart, a window untouched with no reset', () => {
        expect(planLimitWindowsFromAgy(pro)).toEqual([
            { kind: 'weekly', label: null, usedPercent: 0, resetsAt: '2026-12-23T10:09:41.000Z' },
            { kind: 'session', label: null, usedPercent: 0, resetsAt: '2026-12-16T15:09:41.000Z' },
            { kind: 'weekly', label: 'Claude and GPT', usedPercent: 0, resetsAt: null },
            { kind: 'session', label: 'Claude and GPT', usedPercent: 0, resetsAt: null },
        ])
    })

    it('reads the single weekly window of the free tier', () => {
        expect(planLimitWindowsFromAgy(free)).toEqual([{ kind: 'weekly', label: null, usedPercent: 0, resetsAt: '2026-12-23T10:00:41.000Z' }])
    })

    it('reads what is spent from what is left, and the per-model windows of Ultra', () => {
        const bucket = (id: string, window: string, remaining: number) => ({ command: { data: { groups: [{ buckets: [{ id, window, remaining_fraction: remaining, reset_time: '1970-01-01T00:00:00Z' }] }] } } })
        expect(planLimitWindowsFromAgy(bucket('gemini-5h', '5h', 0.25))).toEqual([{ kind: 'session', label: null, usedPercent: 75, resetsAt: null }])
        expect(planLimitWindowsFromAgy(bucket('gemini-argon-weekly', 'weekly', 0))).toEqual([{ kind: 'model', label: 'Gemini 4 Argon', usedPercent: 100, resetsAt: null }])
    })

    it('reads nothing of another shape', () => {
        expect(planLimitWindowsFromAgy(null)).toEqual([])
        expect(planLimitWindowsFromAgy({ command: { data: {} } })).toEqual([])
        expect(planLimitWindowsFromAgy({ command: { data: { groups: [{ buckets: [{ id: 'gemini-5h', window: 'daily', remaining_fraction: 1 }, { id: 'gemini-5h', window: '5h', remaining_fraction: '1' }] }] } } })).toEqual([])
    })
})

describe('a Google AI plan out of one group of models', () => {
    const id = 'cnx-agy-latch'
    const spentClaude = [
        { kind: 'weekly' as const, label: null, usedPercent: 40, resetsAt: '2026-12-23T10:09:41.000Z' },
        { kind: 'session' as const, label: 'Claude and GPT', usedPercent: 100, resetsAt: '2099-12-16T15:09:41.000Z' },
    ]

    it('holds Claude and GPT and leaves Gemini running', () => {
        recordPlanLimits(id, spentClaude)
        armPlanLimitLatch(id, Date.now(), 'agy/claude-opus-5-5')
        expect(isPlanLimitLatched(id, Date.now(), 'agy/claude-sonnet-5-5')).toBe(true)
        expect(isPlanLimitLatched(id, Date.now(), 'agy/gemini-4-neon')).toBe(false)
        expect(isPlanLimitLatched(id)).toBe(true)
        expect(spentPlanWindow(id, 'agy/gemini-4-neon')).toBeNull()
        expect(spentPlanWindow(id, 'agy/claude-opus-5-5')?.resetsAt).toBe('2099-12-16T15:09:41.000Z')
        expect(planLimitLatchEndsAt(id, 'agy/claude-opus-5-5')).toBe(Date.parse('2099-12-16T15:09:41.000Z'))
        clearPlanLimitLatch(id)
        expect(isPlanLimitLatched(id)).toBe(false)
        forgetPlanLimits(id)
    })

    it('keeps Claude held when a Gemini run goes through', () => {
        recordPlanLimits(id, spentClaude)
        armPlanLimitLatch(id, Date.now(), 'agy/claude-opus-5-5')
        clearPlanLimitLatch(id, 'agy/gemini-4-neon')
        expect(isPlanLimitLatched(id, Date.now(), 'agy/claude-opus-5-5')).toBe(true)
        clearPlanLimitLatch(id, 'agy/claude-sonnet-5-5')
        expect(isPlanLimitLatched(id, Date.now(), 'agy/claude-opus-5-5')).toBe(false)
        forgetPlanLimits(id)
    })

    it('holds only the Gemini model whose own window ran out', () => {
        recordPlanLimits(id, [
            { kind: 'session', label: null, usedPercent: 20, resetsAt: '2099-12-16T15:00:00.000Z' },
            { kind: 'model', label: 'Gemini 4 Argon', usedPercent: 100, resetsAt: '2099-12-20T09:00:00.000Z' },
        ])
        armPlanLimitLatch(id, Date.now(), 'agy/gemini-4-argon')
        expect(isPlanLimitLatched(id, Date.now(), 'agy/gemini-4-argon')).toBe(true)
        expect(planLimitLatchEndsAt(id, 'agy/gemini-4-argon')).toBe(Date.parse('2099-12-20T09:00:00.000Z'))
        expect(isPlanLimitLatched(id, Date.now(), 'agy/gemini-4-neon')).toBe(false)
        clearPlanLimitLatch(id, 'agy/gemini-4-neon')
        expect(isPlanLimitLatched(id, Date.now(), 'agy/gemini-4-argon')).toBe(true)
        clearPlanLimitLatch(id)
        forgetPlanLimits(id)
    })
})

// RER-1764: an OpenRouter key or a custom endpoint answering 402 may still pay for its other models.
describe('a connection that cannot pay for one model', () => {
    const now = Date.parse('2026-12-28T15:00:00Z')

    it('holds that model alone for half an hour', () => {
        armCreditLatch('or', 'deepseek/deepseek-v4', now)
        expect(isPlanLimitLatched('or', now, 'deepseek/deepseek-v4')).toBe(true)
        expect(isPlanLimitLatched('or', now, 'mistral/mistral-small')).toBe(false)
        expect(isPlanLimitLatched('or', now)).toBe(true)
        expect(isPlanLimitLatched('or', now + 30 * 60_000, 'deepseek/deepseek-v4')).toBe(false)
        clearPlanLimitLatch('or', 'mistral/mistral-small')
        expect(isPlanLimitLatched('or', now, 'deepseek/deepseek-v4')).toBe(true)
        clearPlanLimitLatch('or', 'deepseek/deepseek-v4')
        expect(isPlanLimitLatched('or', now)).toBe(false)
    })

    it('is never what a paused run waits for', () => {
        armCreditLatch('or', 'deepseek/deepseek-v4', now)
        expect(planLimitLatchEndsAt('or')).toBeNull()
        expect(planLimitLatchEndsAt('or', 'deepseek/deepseek-v4')).toBeNull()
        clearPlanLimitLatch('or')
        expect(isPlanLimitLatched('or', now)).toBe(false)
    })
})
