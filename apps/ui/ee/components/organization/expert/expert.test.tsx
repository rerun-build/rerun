// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import { button, buttons, click, lastButton, submit, type } from '@/ee/test/console-dom'
import { toast } from '@/ee/test/console-mocks'
import { inConsole } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import { ExpertScreen } from './ExpertScreen'

const expertActions = vi.hoisted(() => ({ loadOrganizationExpertAction: vi.fn(), saveOrganizationExpertAction: vi.fn(), submitOrganizationExpertAction: vi.fn(), takeOrganizationExpertOffAction: vi.fn() }))

vi.mock('@/ee/actions/organization-expert.actions', () => expertActions)
vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const complete: ExpertProfile = {
    slug: 'nordlys',
    status: 'draft',
    submittedAt: null,
    plan: 'paid',
    planStartsAt: null,
    name: 'Nordlys',
    headline: 'AI coworkers for clinics',
    type: 'studio',
    location: 'Oslo',
    logoUrl: 'https://files.test/logo.webp',
    ownLogo: false,
    coverUrl: 'https://files.test/cover.webp',
    videoUrl: null,
    bio: 'We build AI coworkers.',
    projects: [{ id: 'p1', imageUrl: 'https://files.test/work.webp', title: 'Front desk', line: '' }],
    skills: ['Agent Design'],
    languages: ['English'],
    budget: null,
    availability: 'available',
    links: ['https://nordlys.test/'],
}

const open = (overrides: Partial<ExpertProfile> = {}, options?: Parameters<typeof inConsole>[1]) => {
    const expert = { ...complete, ...overrides }
    expertActions.loadOrganizationExpertAction.mockResolvedValue({ ok: true, expert })
    return inConsole(
        <WriteGuardProvider>
            <ExpertScreen initial={{ expert }} />
        </WriteGuardProvider>,
        options,
    )
}

const has = (name: string) => buttons().some(candidate => candidate.textContent?.trim() === name || candidate.getAttribute('aria-label') === name)
const page = () => document.body.textContent ?? ''

beforeEach(() => {
    for (const action of Object.values(expertActions)) action.mockReset().mockResolvedValue({ ok: true })
})

describe('the expert profile page', () => {
    it.each<[string, Partial<ExpertProfile>, boolean]>([
        ['ready', {}, true],
        ['taken off', { submittedAt: '2026-12-01T00:00:00Z' }, true],
        ['missing a detail', { headline: '' }, false],
        ['waiting for its plan', { status: 'published', plan: 'trial' }, false],
        ['on the page', { status: 'published' }, false],
        ['declined', { status: 'declined' }, false],
    ])('offers to submit a profile that can be: %s', async (_, overrides, offered) => {
        await open(overrides)
        expect(has('Submit my profile')).toBe(offered)
    })

    it.each<[ExpertProfile['plan'], boolean]>([
        ['none', true],
        ['trial', true],
        ['paid', false],
        ['onRequest', false],
    ])('says the badge comes with the plan only while it has not started: %s', async (plan, locked) => {
        await open({ plan })
        expect(page().includes('With your plan')).toBe(locked)
    })

    it.each<[string, Partial<ExpertProfile>, string]>([
        ['missing a detail', { headline: '' }, 'Hidden until your plan starts on Jan 5, 2027.'],
        ['submitted', { status: 'published' }, 'when your plan starts on Jan 5, 2027.'],
    ])('names the day the plan starts, without its hour: %s', async (_, overrides, line) => {
        await open({ ...overrides, plan: 'trial', planStartsAt: '2027-01-05T12:22:39Z' })
        expect(page()).toContain(line)
    })

    it('submits it and says it is live under a paid plan', async () => {
        await open()
        await click(button('Submit my profile'))
        expect(expertActions.submitOrganizationExpertAction).toHaveBeenCalledTimes(1)
        expect(toast.success).toHaveBeenCalledWith('Submitted. Your profile is live on the Experts page.')
    })

    it('says a submitted profile waits for the plan before there is one', async () => {
        await open({ plan: 'none' })
        await click(button('Submit my profile'))
        expect(toast.success).toHaveBeenCalledWith('Submitted. It goes live when your plan starts.')
    })

    it('takes it off only once confirmed', async () => {
        await open({ status: 'published' })
        await click(button('Take it off the Experts page'))
        expect(expertActions.takeOrganizationExpertOffAction).not.toHaveBeenCalled()
        await click(lastButton('Take it off'))
        expect(expertActions.takeOrganizationExpertOffAction).toHaveBeenCalledTimes(1)
    })

    it('leaves a declined profile to be read, with nothing to edit', async () => {
        await open({ status: 'declined' })
        expect(page()).toContain('Left out of the Experts page')
        expect(buttons().filter(candidate => candidate.getAttribute('aria-label')?.startsWith('Edit'))).toEqual([])
        expect(document.querySelector('[role="radiogroup"]')).toBeNull()
    })

    it('says why nothing can be changed while the organization is suspended', async () => {
        await open({}, { suspended: true })
        await click(button('Submit my profile'))
        expect(expertActions.submitOrganizationExpertAction).not.toHaveBeenCalled()
        expect(page()).toContain('while Nordlys is suspended')
    })
})

describe('the windows of the profile', () => {
    it('opens the window of a missing detail and saves only what it holds', async () => {
        await open({ headline: '' })
        await click(button('Headline'))
        await type('#expert-headline', 'Coworkers for clinics')
        await submit()
        expect(expertActions.saveOrganizationExpertAction).toHaveBeenCalledWith({ name: 'Nordlys', headline: 'Coworkers for clinics', location: 'Oslo', type: 'studio' })
    })

    it('keeps the window open on a refusal, with what was typed', async () => {
        expertActions.saveOrganizationExpertAction.mockResolvedValue({ ok: false, code: 'expertLinkInvalid', error: 'x' })
        await open({ headline: '' })
        await click(button('Headline'))
        await type('#expert-headline', 'Coworkers for clinics')
        await submit()
        expect(document.querySelector<HTMLInputElement>('#expert-headline')?.value).toBe('Coworkers for clinics')
        expect(document.querySelector('[role="alert"]')).not.toBeNull()
    })

    it('does not save a link that is not one', async () => {
        await open()
        await click(button('Edit: Links'))
        await type('[inputmode="url"]', 'javascript:alert(1)')
        expect(page()).toContain('Not a link yet')
        await submit()
        expect(expertActions.saveOrganizationExpertAction).not.toHaveBeenCalled()
    })

    it('takes a video from YouTube alone', async () => {
        await open()
        await click(button('Edit: Intro video'))
        await type('#expert-video', 'https://evil.test/watch?v=dQw4w9WgXcQ')
        await submit()
        expect(expertActions.saveOrganizationExpertAction).not.toHaveBeenCalled()
        await type('#expert-video', 'https://youtu.be/dQw4w9WgXcQ?si=share')
        await submit()
        expect(expertActions.saveOrganizationExpertAction).toHaveBeenCalledWith({ videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
    })
})
