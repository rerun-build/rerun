import { describe, expect, it, vi } from 'vitest'
import { subjectEmailAt, type TrialCalendarFacts } from './trial-calendar'

const approved = vi.hoisted(() => new Set<string>())
vi.mock('@/lib/whatsapp/templates', () => ({ isTemplateApproved: (key: string) => approved.has(key) }))

const AT = new Date('2026-12-14T15:00:00Z')
const HOUR = 60 * 60_000
const TRIAL_STARTED = new Date(AT.getTime() - 3 * HOUR)
const facts = (overrides: Partial<TrialCalendarFacts> = {}): TrialCalendarFacts => ({ stepsDone: new Set(), whatsappReachable: false, whatsappSent: new Map(), trialStartedAt: TRIAL_STARTED, ...overrides })

describe('subjectEmailAt', () => {
    it('sends the email at its own moment to someone WhatsApp cannot reach', () => {
        approved.add('trial_connect_ai')
        expect(subjectEmailAt(facts(), 'ai', AT)).toEqual(AT)
    })

    it('waits for the WhatsApp message of a reachable person, then gives it a day', () => {
        approved.add('trial_connect_ai')
        const sent = new Date(AT.getTime() + HOUR)
        expect(subjectEmailAt(facts({ whatsappReachable: true, whatsappSent: new Map([['trial_connect_ai', sent]]) }), 'ai', AT)).toEqual(new Date(sent.getTime() + 24 * HOUR))
    })

    it('sends the email once the days of the WhatsApp actions are over, when the message never went', () => {
        approved.add('trial_connect_ai')
        expect(subjectEmailAt(facts({ whatsappReachable: true }), 'ai', AT)).toEqual(new Date(TRIAL_STARTED.getTime() + 72 * HOUR))
        const dayFour = new Date(TRIAL_STARTED.getTime() + 96 * HOUR)
        expect(subjectEmailAt(facts({ whatsappReachable: true }), 'ai', dayFour)).toEqual(dayFour)
    })

    it('does not wait for a WhatsApp message Bird cannot send yet', () => {
        approved.clear()
        expect(subjectEmailAt(facts({ whatsappReachable: true }), 'team', AT)).toEqual(AT)
    })

    it('says nothing once the action is done', () => {
        expect(subjectEmailAt(facts({ stepsDone: new Set(['ai_provider']) }), 'ai', AT)).toBeNull()
    })
})
