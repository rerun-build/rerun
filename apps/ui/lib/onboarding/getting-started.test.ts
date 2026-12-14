import { describe, expect, it, vi } from 'vitest'

vi.mock('@rerun/cloud/phone', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_PHONE }))

import { doneCount, GETTING_STARTED_STEPS, isComplete, nextStep, NO_PROGRESS, progressOf, rewardsOf, stepsOf } from './getting-started'

describe('progressOf', () => {
    it('reads the three steps worth a day, and ignores the other rows', () => {
        const progress = progressOf(new Set(['first_agent', 'ai_provider', 'schedule', 'payment_method', 'reward', 'reward_ai_provider', 'dismissed']), null)
        expect(progress).toEqual({ ai_provider: true, work_tool: false, invite: false, phone: null, mobile_app: null })
        expect(doneCount(progress)).toBe(1)
    })

    it('lists the three actions first, then the phone and the mobile app once they are known', () => {
        expect(stepsOf(progressOf(new Set(), null)).map(step => step.id)).toEqual(['ai_provider', 'work_tool', 'invite'])
        expect(stepsOf(progressOf(new Set(), 'none', { mobileApp: false })).map(step => step.id)).toEqual(['ai_provider', 'work_tool', 'invite', 'phone', 'mobile_app'])
    })

    it('leaves the phone out where an organization runs the workspace', () => {
        expect(progressOf(new Set(), 'none', { sold: false }).phone).toBeNull()
    })

    it('counts the phone done only once its number is verified', () => {
        for (const status of ['none', 'pending', 'skipped', 'unverifiable'] as const) expect(progressOf(new Set(), status).phone).toBe(false)
        expect(progressOf(new Set(), 'verified').phone).toBe(true)
    })
})

describe('nextStep and isComplete', () => {
    it('leads to the first step not done, in list order', () => {
        expect(nextStep({ ...NO_PROGRESS, ai_provider: true })?.id).toBe('work_tool')
        expect(nextStep({ ...NO_PROGRESS, ai_provider: true, work_tool: true, invite: true, phone: false, mobile_app: false })?.id).toBe('phone')
    })

    it('is complete once every step shown is done', () => {
        const three = progressOf(new Set(['ai_provider', 'work_tool', 'invite']), null)
        expect(isComplete(three)).toBe(true)
        expect(nextStep(three)).toBeNull()
        expect(isComplete({ ...three, mobile_app: false })).toBe(false)
    })
})

describe('rewardsOf', () => {
    const running = { running: true, room: 3 }

    it('offers a day for each of the three actions while a trial runs', () => {
        expect(rewardsOf(new Set(), running)).toEqual({ ai_provider: 'available', work_tool: 'available', invite: 'available' })
    })

    it('keeps a day shown as added once it was, trial or not', () => {
        expect(rewardsOf(new Set(['reward_work_tool']), { running: false, room: 0 })).toEqual({ ai_provider: null, work_tool: 'granted', invite: null })
    })

    it('offers only the days that still fit under the ceiling, in list order', () => {
        expect(rewardsOf(new Set(['reward_ai_provider']), { running: true, room: 1 })).toEqual({ ai_provider: 'granted', work_tool: 'available', invite: null })
        expect(rewardsOf(new Set(), { running: true, room: 0 })).toEqual({ ai_provider: null, work_tool: null, invite: null })
    })

    it('offers nothing more to a workspace that won the former three days for the whole list', () => {
        expect(rewardsOf(new Set(['reward']), running)).toEqual({ ai_provider: null, work_tool: null, invite: null })
    })
})

describe('skippable steps', () => {
    it('only lets the invitation be skipped', () => {
        expect(GETTING_STARTED_STEPS.filter(step => step.skippable).map(step => step.id)).toEqual(['invite'])
    })
})
