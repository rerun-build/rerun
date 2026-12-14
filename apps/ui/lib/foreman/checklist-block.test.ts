import { describe, expect, it, vi } from 'vitest'

vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))

import { NO_PROGRESS } from '@/lib/onboarding/getting-started'
import { checklistBlock, subscriptionRelaunchBlock } from './checklist-block'

describe('checklistBlock', () => {
    it('says how far the workspace got and names the one step to lead to next', () => {
        const block = checklistBlock({ ...NO_PROGRESS, ai_provider: true, work_tool: true })
        expect(block).toMatch(/2 of 3 steps of its checklist are done/)
        expect(block).toContain('The next step: invite a teammate: ask for the addresses with ask_user, then invite_members')
        expect(block).toContain('never the whole list')
        expect(block).toContain('checkIn set to true')
    })

    it('tells a check-in what the next step is, never how: it talks to nobody and holds none of those tools', () => {
        const block = checklistBlock({ ...NO_PROGRESS, ai_provider: true, work_tool: true }, { checkin: true })
        expect(block).toContain('The next step: invite a teammate.')
        expect(block).toContain('only when it is the most useful thing to tell them today')
        for (const tool of ['ask_user', 'invite_members', 'schedule_create', 'open_settings']) expect(block).not.toContain(tool)
    })

    it('has the plan card left right after the first coworker, before its setup runs on the credit', () => {
        const block = checklistBlock(NO_PROGRESS, { planCard: true })
        expect(block).toContain('call offer_subscription with moment first_coworker in that same reply, before its setup runs')
        expect(block).toContain('never list them yourself')
        expect(checklistBlock(NO_PROGRESS, { checkin: true, planCard: true })).not.toContain('offer_subscription')
    })

    it('leads to the plan card as the next step once the first coworker is there', () => {
        const block = checklistBlock(NO_PROGRESS, { planCard: true, firstCoworker: true })
        expect(block).toContain('The next step: plug in their own AI subscription or an API key: call offer_subscription with moment first_coworker')
        expect(block).not.toContain('in that same reply, before its setup runs')
    })

    it('leads to the AI providers panel where the card is not drawn: the phone, an API caller', () => {
        const block = checklistBlock(NO_PROGRESS, { firstCoworker: true })
        expect(block).toContain('The next step: plug in their own AI subscription or an API key, from the AI providers panel (open_settings on ai_providers)')
        expect(block).not.toContain('offer_subscription')
        expect(checklistBlock(NO_PROGRESS)).not.toContain('offer_subscription')
    })

    it('stops leading to the AI subscription once they said "Not now" to the card', () => {
        const block = checklistBlock(NO_PROGRESS, { planCard: true, offerDeclined: true, firstCoworker: true })
        expect(block).toContain('The next step: connect a work tool to one of their coworkers')
        expect(block).not.toContain('offer_subscription')
        expect(checklistBlock(NO_PROGRESS, { planCard: true, offerDeclined: true })).not.toContain('offer_subscription')
    })

    it('hands the one relaunch over only when the hub says it is due', () => {
        expect(subscriptionRelaunchBlock(true)).toContain('call offer_subscription with moment low_credit')
        expect(subscriptionRelaunchBlock(true)).toContain('the last time you offer it')
        expect(subscriptionRelaunchBlock(false)).toBeNull()
        expect(subscriptionRelaunchBlock(undefined)).toBeNull()
    })

    it('says nothing once the checklist is finished, hidden or never read', () => {
        expect(checklistBlock({ ...NO_PROGRESS, ai_provider: true, work_tool: true, invite: true })).toBeNull()
        expect(checklistBlock(null)).toBeNull()
        expect(checklistBlock(undefined)).toBeNull()
    })
})
