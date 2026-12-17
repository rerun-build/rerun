import { Platform } from 'react-native'

import { forgetPerson, identifyPerson, joinWorkspaceGroup, posthog, registerWorkspace, track } from '@/lib/analytics'

jest.mock('posthog-react-native', () =>
    jest.fn().mockImplementation((_token: string, options: object) => ({ options, capture: jest.fn(), identify: jest.fn(), register: jest.fn(), group: jest.fn(), reset: jest.fn(), screen: jest.fn(), flush: jest.fn().mockResolvedValue(undefined) }))
)

const client = posthog as unknown as { options: Record<string, unknown>; capture: jest.Mock; identify: jest.Mock; register: jest.Mock; group: jest.Mock; reset: jest.Mock; flush: jest.Mock }

describe('analytics', () => {
    it('sends nothing from a development build, and reports to the EU host of the web project', () => {
        expect(client.options).toMatchObject({ disabled: true, host: 'https://eu.i.posthog.com' })
    })

    it('never records sessions: a screenshot a second froze the main thread (RER-982)', () => {
        expect(client.options.enableSessionReplay).toBe(false)
        expect(client.options).not.toHaveProperty('sessionReplayConfig')
    })

    it('captures the events of the web map with their properties', () => {
        track('phone_verification_completed', { channel: 'sms', context: 'sign_in' })
        expect(client.capture).toHaveBeenCalledWith('phone_verification_completed', { channel: 'sms', context: 'sign_in' })
    })

    it('sets the onboarding answers on the person with the event', () => {
        track('onboarding_step_completed', { step: 'role', answer: 'Sales', industry: 'saas' }, { set: { onboarding_role: 'Sales', onboarding_industry: 'saas' } })
        expect(client.capture).toHaveBeenCalledWith('onboarding_step_completed', { step: 'role', answer: 'Sales', industry: 'saas', $set: { onboarding_role: 'Sales', onboarding_industry: 'saas' } })
    })

    it('puts the onboarding answers on the workspace group', () => {
        joinWorkspaceGroup(42, { onboarding_role: 'Sales' })
        expect(client.group).toHaveBeenLastCalledWith('workspace', '42', { onboarding_role: 'Sales' })
    })

    it('identifies by email like the web, and flags a non-production person as internal', () => {
        identifyPerson('33600000422@phone.rerun.build')
        expect(client.identify).toHaveBeenCalledWith('33600000422@phone.rerun.build', { $set: { email: '33600000422@phone.rerun.build', $internal_or_test_user: true } })
    })

    it('puts the person in the workspace group the web and the server report to', () => {
        registerWorkspace(42)
        expect(client.register).toHaveBeenCalledWith({ workspace_id: 42 })
        expect(client.group).toHaveBeenCalledWith('workspace', '42')
    })

    it('sends what is queued before a sign-out wipes the person, and keeps the platform on every event after', async () => {
        client.register.mockClear()
        await forgetPerson()
        expect(client.flush.mock.invocationCallOrder[0]).toBeLessThan(client.reset.mock.invocationCallOrder[0])
        expect(client.register).toHaveBeenCalledWith({ platform: Platform.OS, app_environment: 'local' })
    })
})
