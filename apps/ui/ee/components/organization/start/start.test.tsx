// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { button, buttons, click, container, isOff, render, type } from '@/ee/test/console-dom'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/organization/start', useSearchParams: () => new URLSearchParams() }))

// Pinned, so the quote shows with or without Rerun Cloud's folder.
vi.mock('@rerun/cloud/testimonials', () => ({
    WHITE_LABEL_TESTIMONIAL: { id: 'agency', quote: 'Our clients think we built it.', author: 'Ada Lane', role: 'Founder', company: 'Lane Studio' },
    testimonialCopy: (testimonial: { quote: string; role: string }) => testimonial,
}))

// The steps swap at once: what a step says is tested here, not how it slides.
vi.mock('@rerun/ui/steps', async importOriginal => ({ ...(await importOriginal<object>()), StepTransition: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('./LazyAgencyShowcase', () => ({ LazyAgencyShowcase: () => <div data-showcase /> }))

const start = vi.hoisted(() => ({ openOrganizationAction: vi.fn(), readOrganizationCheckoutAction: vi.fn() }))
vi.mock('@/ee/actions/organization-start.actions', () => start)
const team = vi.hoisted(() => ({ inviteOrganizationTeamMemberAction: vi.fn(), listOrganizationTeamAction: vi.fn(), revokeOrganizationTeamInvitationAction: vi.fn() }))
vi.mock('@/ee/actions/organization.actions', () => team)
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const analytics = vi.hoisted(() => ({ identifyPerson: vi.fn(), track: vi.fn(), getCookie: vi.fn(), readAttribution: vi.fn(() => ({ first: {}, last: {} })), setSharedCookie: vi.fn(), deleteSharedCookie: vi.fn() }))
vi.mock('@rerun/analytics/client', () => analytics)

const { StartScreen } = await import('./StartScreen')
const { StartDoneScreen, StartDoneView } = await import('./StartDone')

const EMAIL = 'founder@studio.test'
const text = () => container.textContent ?? ''
const tracked = (event: string) => analytics.track.mock.calls.filter(([name]) => name === event).map(([, properties]) => properties)
const assign = vi.fn()

let loads = 0
const arrive = (overrides: Partial<Parameters<typeof StartScreen>[0]> = {}) =>
    render(<StartScreen key={++loads} initialName="" workspaces={null} userId="user-1" signedUpAt={new Date().toISOString()} email={EMAIL} closeHref="/" otherTeam={null} rating={null} {...overrides} />)

// As Continue does, whose button sits outside the form it sends.
const send = (step: 'organization' | 'source') => act(async () => document.querySelector<HTMLFormElement>(`#white-label-${step}`)!.requestSubmit())
const nameIt = async (name = 'Nordlys') => {
    await type('#white-label-name', name)
    await click(button('Agency'))
}

const invitation = (email: string) => ({ id: `invitation-${email}`, email, role: 'admin', createdAt: '2026-12-31T10:00:00Z', expiresAt: '2027-01-07T10:00:00Z', invitedBy: 'user-1' })

beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    vi.spyOn(window.location, 'assign').mockImplementation(assign)
    start.openOrganizationAction.mockResolvedValue({ ok: true, organizationId: 'org-1', created: true })
    const invited: string[] = []
    team.inviteOrganizationTeamMemberAction.mockImplementation(async (email: string) => {
        invited.push(email)
        return { ok: true }
    })
    team.listOrganizationTeamAction.mockImplementation(async () => ({ ok: true, members: [], invitations: invited.map(invitation), currentUserId: 'user-1', currentRole: 'owner' }))
    team.revokeOrganizationTeamInvitationAction.mockResolvedValue({ ok: true })
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('the organization, first', () => {
    it('keeps Continue pressable, and says what is missing', async () => {
        await arrive()
        expect(isOff(button('Continue'))).toBe(true)
        expect(button('Continue').disabled).toBe(false)
        expect(text()).not.toContain('Add a name to continue.')

        await send('organization')
        expect(text()).toContain('Add a name to continue.')
        expect(text()).toContain('Pick one to continue.')
        expect(document.activeElement?.id).toBe('white-label-name')
        expect(tracked('white_label_start_continue_blocked')).toEqual([{ missing: 'name_and_kind' }])

        await nameIt()
        expect(isOff(button('Continue'))).toBe(false)
    })

    it('says what to change in a name as it is typed', async () => {
        await arrive()
        await type('#white-label-name', 'Nordlys <3 #1')
        expect(text()).toContain("Remove < #. Names can't use { } < > # or |.")
        await type('#white-label-name', 'a'.repeat(43))
        expect(text()).toContain('Keep it to 40 characters. This one has 43.')
        await click(button('Agency'))
        await send('organization')
        expect(text()).toContain('Your organization')
        expect(start.openOrganizationAction).not.toHaveBeenCalled()
    })

    it('asks for no card and shows no price, but what an agency and the reviews say', async () => {
        await arrive({ rating: { score: 4.7, count: 23 } })
        expect(text()).not.toContain('$')
        expect(text()).toContain('Our clients think we built it.')
        expect(text()).toContain('23 reviews')
        expect(document.querySelector('[aria-label="Rated 4.7 out of 5"]')).not.toBeNull()
        expect(text()).toContain(`Signed in as ${EMAIL}`)
    })

    it('says nothing of reviews that could not be read', async () => {
        await arrive()
        expect(document.querySelector('a[href*="trustpilot"]')).toBeNull()
    })

    it('tells a teammate of another agency that this one is their own', async () => {
        await arrive({ otherTeam: 'Lane Studio' })
        expect(text()).toContain("You're on the Lane Studio team.")
        expect(document.querySelector('a[href="/organization"]')?.textContent).toBe('Open Lane Studio instead')
    })

    it('keeps the workspaces picked on the site for the payment', async () => {
        await arrive({ workspaces: 12, initialName: 'Studio Nova' })
        expect(sessionStorage.getItem('rerun:white-label-workspaces')).toBe('12')
        expect(document.querySelector<HTMLInputElement>('#white-label-name')!.value).toBe('Studio Nova')
    })
})

describe('where a new account heard of Rerun', () => {
    const toSource = async () => {
        await arrive()
        await nameIt('  Nordlys ')
        await send('organization')
    }

    it('is asked before the organization opens, with one more detail for some answers', async () => {
        await toSource()
        expect(text()).toContain('How did you find us?')
        expect(start.openOrganizationAction).not.toHaveBeenCalled()

        await send('source')
        expect(text()).toContain('Pick one to continue.')
        expect(start.openOrganizationAction).not.toHaveBeenCalled()

        await click(button('AppSumo'))
        expect(document.querySelector('#white-label-source-detail')).toBeNull()
        await click(button('Reddit'))
        await type('#white-label-source-detail', ' r/agency ')
        await send('source')
        expect(start.openOrganizationAction).toHaveBeenCalledExactlyOnceWith({ name: 'Nordlys', kind: 'agency', source: 'reddit', sourceDetail: 'r/agency' })
        expect(text()).toContain('Invite your team')
    })

    it('is told to the analytics without what was typed', async () => {
        await toSource()
        await click(button('YouTube'))
        await type('#white-label-source-detail', 'A private channel')
        await send('source')
        expect(tracked('white_label_source_submitted')).toEqual([{ source: 'youtube', position: 2, detail_filled: true, seconds: expect.any(Number) }])
        expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(/private channel|nordlys/i)
    })

    it('keeps every answer on the way back', async () => {
        await toSource()
        await click(button('LinkedIn'))
        await click(button('Back'))
        expect(document.querySelector<HTMLInputElement>('#white-label-name')!.value).toBe('  Nordlys ')
        await send('organization')
        expect(button('LinkedIn').getAttribute('aria-checked')).toBe('true')
    })

    it('opens the organization once, however many times Continue is pressed', async () => {
        await toSource()
        await click(button('X'))
        let answer: (value: unknown) => void = () => {}
        start.openOrganizationAction.mockReturnValue(new Promise(resolve => (answer = resolve)))
        await send('source')
        await send('source')
        expect(button('Back').disabled).toBe(true)
        await act(async () => answer({ ok: true, organizationId: 'org-1', created: true }))
        expect(start.openOrganizationAction).toHaveBeenCalledOnce()
        expect(text()).toContain('Invite your team')
    })

    it.each([
        ['refuses', async () => ({ ok: false, error: 'invalid', code: 'organizationNameInvalid', params: { max: 40 } })],
        ['never answers', async () => Promise.reject(new Error('offline'))],
    ])('stays where it is when the server %s, and lets the person try again', async (_case, answer) => {
        await toSource()
        await click(button('TikTok'))
        start.openOrganizationAction.mockImplementationOnce(answer)
        await send('source')
        expect(container.querySelector('[role="alert"]')?.textContent).toBeTruthy()
        expect(text()).toContain('How did you find us?')
        await send('source')
        expect(text()).toContain('Invite your team')
    })
})

describe('an account that was already on Rerun', () => {
    it('is not asked where it heard of it: the organization opens from the first step', async () => {
        await arrive({ signedUpAt: null })
        expect(tracked('white_label_start_viewed')).toEqual([{ account: 'signed_in' }])
        expect(text()).not.toContain('Source')
        await nameIt()
        await send('organization')
        expect(start.openOrganizationAction).toHaveBeenCalledExactlyOnceWith({ name: 'Nordlys', kind: 'agency', source: null, sourceDetail: null })
        expect(text()).toContain('Invite your team')
        expect(tracked('white_label_source_submitted')).toEqual([{ source: 'existing_account', position: null, detail_filled: false, seconds: expect.any(Number) }])
    })
})

describe('the team, last', () => {
    const toTeam = async () => {
        await arrive({ signedUpAt: null })
        await nameIt()
        await send('organization')
    }
    const typeEmail = (email: string) => type('#invite-email', email)

    it('invites at once, lists who was invited, then goes on with how many', async () => {
        await toTeam()
        expect(isOff(button('Continue'))).toBe(true)
        await typeEmail('sam@studio.test')
        await click(button('Invite'))
        expect(team.inviteOrganizationTeamMemberAction).toHaveBeenCalledExactlyOnceWith('sam@studio.test', 'admin')
        expect(text()).toContain('sam@studio.test')
        expect(text()).toContain('Invited · not joined yet')
        expect(assign).not.toHaveBeenCalled()

        await click(button('Continue'))
        expect(assign).toHaveBeenCalledExactlyOnceWith('/organization/getting-started?welcome=1&invited=1')
        expect(JSON.stringify(analytics.track.mock.calls)).not.toContain('sam@')
    })

    it('sends the address still typed when Continue is pressed', async () => {
        await toTeam()
        await typeEmail('sam@studio.test')
        await click(button('Continue'))
        expect(team.inviteOrganizationTeamMemberAction).toHaveBeenCalledExactlyOnceWith('sam@studio.test', 'admin')
        expect(assign).toHaveBeenCalledExactlyOnceWith('/organization/getting-started?welcome=1&invited=1')
    })

    it.each([
        ['their own address', EMAIL, "That's your email.", 'own_email'],
        ['half an address', 'sam@', 'Enter a valid email address.', 'invalid'],
    ])('refuses %s, and stays', async (_case, email, said, reason) => {
        await toTeam()
        await typeEmail(email)
        await click(button('Continue'))
        expect(text()).toContain(said)
        expect(tracked('white_label_start_team_invalid')).toEqual([{ reason }])
        expect(team.inviteOrganizationTeamMemberAction).not.toHaveBeenCalled()
        expect(assign).not.toHaveBeenCalled()
    })

    it('refuses the same address twice', async () => {
        await toTeam()
        await typeEmail('sam@studio.test')
        await click(button('Invite'))
        await typeEmail('Sam@Studio.test')
        await click(button('Invite'))
        expect(text()).toContain('This email is already on the list.')
        expect(team.inviteOrganizationTeamMemberAction).toHaveBeenCalledOnce()
        expect(tracked('white_label_start_team_invalid')).toEqual([{ reason: 'duplicate' }])
    })

    it('stays when the invitation could not leave', async () => {
        await toTeam()
        team.inviteOrganizationTeamMemberAction.mockResolvedValueOnce({ ok: false, error: 'down', code: 'sendInvitationFailed' })
        await typeEmail('sam@studio.test')
        await click(button('Continue'))
        expect(container.querySelector('[role="alert"]')?.textContent).toBeTruthy()
        expect(assign).not.toHaveBeenCalled()
        await click(button('Continue'))
        expect(assign).toHaveBeenCalledOnce()
    })

    it('hands over the link where no email leaves, before going on', async () => {
        await toTeam()
        team.inviteOrganizationTeamMemberAction.mockResolvedValueOnce({ ok: true, inviteUrl: 'https://rerun.test/invite/1' })
        team.listOrganizationTeamAction.mockResolvedValueOnce({ ok: true, members: [], invitations: [invitation('sam@studio.test')], currentUserId: 'user-1', currentRole: 'owner' })
        await typeEmail('sam@studio.test')
        await click(button('Continue'))
        expect(container.innerHTML).toContain('https://rerun.test/invite/1')
        expect(assign).not.toHaveBeenCalled()
        await click(button('Continue'))
        expect(assign).toHaveBeenCalledExactlyOnceWith('/organization/getting-started?welcome=1&invited=1')
    })

    it('takes an invitation back', async () => {
        await toTeam()
        await typeEmail('sam@studio.test')
        await click(button('Invite'))
        await click(button('Cancel the invitation of sam@studio.test'))
        expect(team.revokeOrganizationTeamInvitationAction).toHaveBeenCalledExactlyOnceWith('invitation-sam@studio.test')
        await click(button('Skip for now'))
        expect(assign).toHaveBeenCalledExactlyOnceWith('/organization/getting-started?welcome=1')
    })

    it('says what is missing, and can be skipped', async () => {
        await toTeam()
        await click(button('Continue'))
        expect(text()).toContain('Add an email, or skip for now.')
        expect(assign).not.toHaveBeenCalled()
        await click(button('Skip for now'))
        expect(team.inviteOrganizationTeamMemberAction).not.toHaveBeenCalled()
        expect(tracked('white_label_start_team_skipped')).toEqual([{ had_typed: false }])
        expect(assign).toHaveBeenCalledExactlyOnceWith('/organization/getting-started?welcome=1')
    })

    it('has no way back: the organization is open', async () => {
        await toTeam()
        expect(buttons().some(candidate => candidate.getAttribute('aria-label') === 'Back')).toBe(false)
        expect(document.querySelector('a[aria-label="Close"]')?.getAttribute('href')).toBe('/organization/getting-started?welcome=1')
    })
})

describe('the account born on the way (RER-1935)', () => {
    const cookies = new Map<string, string>()
    const CAMPAIGN = { utm_source: 'youtube', utm_campaign: 'white-label-launch', utm_content: 'video-1' }
    const viewed = () => tracked('white_label_start_viewed').map(({ account }) => account)
    const fbq = vi.fn()
    const affiliateSignup = vi.fn()

    beforeEach(() => {
        cookies.clear()
        analytics.getCookie.mockImplementation((name: string) => cookies.get(name))
        analytics.setSharedCookie.mockImplementation((name: string, value: string) => void cookies.set(name, value))
        analytics.deleteSharedCookie.mockImplementation((name: string) => void cookies.delete(name))
        analytics.readAttribution.mockReturnValue({ first: CAMPAIGN, last: CAMPAIGN })
        window.fbq = fbq
        window.Affonso = { signup: affiliateSignup }
    })

    afterEach(() => {
        delete window.fbq
        delete window.Affonso
        analytics.readAttribution.mockReturnValue({ first: {}, last: {} })
    })

    it('is reported once, with the campaign that brought it', async () => {
        cookies.set('rr_signup_intent', 'google')
        await arrive()
        expect(analytics.identifyPerson).toHaveBeenCalledWith(EMAIL, expect.objectContaining({ email: EMAIL }))
        expect(analytics.track.mock.calls.filter(([event]) => event === 'account_created')).toEqual([
            [
                'account_created',
                { method: 'google', last_utm_source: 'youtube', last_utm_campaign: 'white-label-launch', last_utm_content: 'video-1' },
                expect.objectContaining({ setOnce: { initial_utm_source: 'youtube', initial_utm_campaign: 'white-label-launch', initial_utm_content: 'video-1' } }),
            ],
        ])
        const born = analytics.track.mock.calls.findIndex(([event]) => event === 'account_created')
        expect(analytics.identifyPerson.mock.invocationCallOrder[0]).toBeLessThan(analytics.track.mock.invocationCallOrder[born]!)
        expect(fbq).toHaveBeenCalledExactlyOnceWith('track', 'CompleteRegistration', { content_name: 'white_label' }, { eventID: 'reg_user-1' })
        expect(affiliateSignup).toHaveBeenCalledExactlyOnceWith({ email: EMAIL, externalUserId: 'user-1' })
        expect(cookies.has('rr_signup_at')).toBe(true)
        expect(cookies.has('rr_signup_intent')).toBe(false)

        await arrive()
        expect(tracked('account_created')).toHaveLength(1)
        expect(viewed()).toEqual(['created', 'created'])
    })

    it.each([
        ['was already signed in', {}, 0, 'created'],
        ['was already reported', { rr_signup_intent: 'email', rr_signup_at: '1' }, 0, 'created'],
        ['signed up more than an hour ago', { rr_signup_intent: 'email' }, 61 * 60 * 1000, 'signed_in'],
    ])('is not reported when it %s', async (_case, held, age, account) => {
        for (const [name, value] of Object.entries(held)) cookies.set(name, value)
        await arrive({ signedUpAt: new Date(Date.now() - age).toISOString() })
        expect(viewed()).toEqual([account])
        expect(tracked('account_created')).toEqual([])
        expect(fbq).not.toHaveBeenCalled()
        expect(affiliateSignup).not.toHaveBeenCalled()
    })

    it('is not named without an address', async () => {
        await arrive({ email: null })
        expect(analytics.identifyPerson).not.toHaveBeenCalled()
        expect(text()).not.toContain('Signed in as')
    })
})

describe('the return from a Checkout opened by the former sign-up', () => {
    it('waits for the organization, then says when it takes long', async () => {
        await render(<StartDoneView state="pending" closeHref="/" />)
        expect(text()).toContain('Opening your organization')
        expect(text()).not.toContain('longer than usual')
        await render(<StartDoneView state="slow" closeHref="/" />)
        expect(text()).toContain('This is taking longer than usual')
    })

    it.each([
        ['canceled', 'Nothing was charged.'],
        ['trialUsed', 'This card already had a free trial'],
    ] as const)('leads back to the form: %s', async (state, said) => {
        await render(<StartDoneView state={state} closeHref="/" />)
        expect(text()).toContain(said)
        expect(document.querySelector('a[href="/organization/start"]')?.textContent).toBe('Back to the form')
    })

    it('opens the console once the organization is there', async () => {
        vi.useFakeTimers()
        start.readOrganizationCheckoutAction.mockResolvedValueOnce({ ok: true, state: 'pending' }).mockResolvedValue({ ok: true, state: 'ready', client: null })
        await render(<StartDoneScreen sessionId="cs_1" initial="pending" closeHref="/" />)
        await act(async () => vi.advanceTimersByTimeAsync(4_000))
        expect(assign).toHaveBeenCalledExactlyOnceWith('/organization')
    })

    it('stops asking once the check keeps failing, and says to reload', async () => {
        vi.useFakeTimers()
        start.readOrganizationCheckoutAction.mockResolvedValue({ ok: false, error: 'down' })
        await render(<StartDoneScreen sessionId="cs_1" initial="pending" closeHref="/" />)
        await act(async () => vi.advanceTimersByTimeAsync(10_000))
        expect(text()).toContain('We can’t check your organization right now')
        await act(async () => vi.advanceTimersByTimeAsync(120_000))
        expect(start.readOrganizationCheckoutAction).toHaveBeenCalledTimes(5)
    })

    it('asks less often once the organization takes long', async () => {
        vi.useFakeTimers()
        start.readOrganizationCheckoutAction.mockResolvedValue({ ok: true, state: 'pending' })
        await render(<StartDoneScreen sessionId="cs_1" initial="pending" closeHref="/" />)
        await act(async () => vi.advanceTimersByTimeAsync(32_000))
        expect(text()).toContain('This is taking longer than usual')
        const asked = start.readOrganizationCheckoutAction.mock.calls.length
        await act(async () => vi.advanceTimersByTimeAsync(30_000))
        expect(start.readOrganizationCheckoutAction).toHaveBeenCalledTimes(asked + 3)
    })
})
