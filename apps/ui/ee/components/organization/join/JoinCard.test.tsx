// @vitest-environment happy-dom
import { RERUN_BRAND } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { button, click, container, render } from '@/ee/test/console-dom'
import { router, teamActions, toast } from '@/ee/test/console-mocks'

import { JoinCard } from './JoinCard'

const signOut = vi.hoisted(() => vi.fn())

vi.mock('@/ee/actions/organization-team.actions', async () => (await import('@/ee/test/console-mocks')).teamActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({ auth: { signOut } }) }))
vi.mock('@/lib/notifications/web-push', () => ({ dropWebPush: vi.fn() }))

type Invitation = Parameters<typeof JoinCard>[0]['invitation']

const EMAIL = 'ines@nordlys.test'
const host = { organizationName: 'Nordlys', brand: { ...RERUN_BRAND, organizationId: 'o', name: 'Nordlys' }, inviter: 'Camille' }
const ready = { status: 'ready', email: EMAIL, role: 'admin', ...host } satisfies Invitation
const accept = teamActions.acceptOrganizationInvitationAction

let visited: string[]

beforeEach(() => {
    accept.mockReset().mockResolvedValue({ ok: true, organizationId: 'o' })
    signOut.mockReset().mockResolvedValue({ error: null })
    for (const mock of [router.replace, router.refresh, toast.success]) mock.mockReset()
    visited = []
    window.history.replaceState(null, '', '/organization/invite/tok')
    vi.spyOn(window.location, 'href', 'set').mockImplementation(url => void visited.push(url))
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('JoinCard', () => {
    const show = (invitation: Invitation) => render(<JoinCard token="tok" invitation={invitation} />)

    it('joins with the button only, then opens the console', async () => {
        await show(ready)
        expect(container.textContent).toContain('Camille invited you')
        expect(container.textContent).toContain('You join as a Member.')
        expect(accept).not.toHaveBeenCalled()
        await click(button('Join Nordlys'))
        expect(accept).toHaveBeenCalledExactlyOnceWith('tok')
        expect(toast.success).toHaveBeenCalledWith('You joined the Nordlys team', { description: 'Admins handle the brand, the domain and the billing.' })
        expect(router.replace).toHaveBeenCalledWith('/organization')
    })

    it('waits for a signed-out visitor to press before the sign-in', async () => {
        await show({ ...ready, status: 'signedOut' })
        expect(container.textContent).toContain(`Sign in or create your account with ${EMAIL} to join.`)
        expect(visited).toEqual([])
        await click(button('Continue'))
        expect(visited).toEqual(['/auth?email=ines%40nordlys.test&next=%2Forganization%2Finvite%2Ftok'])
        expect(accept).not.toHaveBeenCalled()
    })

    it('offers another account to change, never to join', async () => {
        await show({ ...ready, status: 'otherAccount' })
        expect(container.textContent).toContain('Wrong account')
        await click(button(`Sign in as ${EMAIL}`))
        expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' })
        expect(visited).toEqual(['/auth?email=ines%40nordlys.test&next=%2Forganization%2Finvite%2Ftok'])
        expect(accept).not.toHaveBeenCalled()
    })

    it.each<[Invitation, string]>([
        [{ status: 'notFound' }, 'Invitation not found'],
        [{ status: 'expired', ...host }, 'Ask Camille to send a new one.'],
        [{ status: 'expired', ...host, inviter: null }, 'Ask an admin of the team to send a new one.'],
        [{ status: 'used', ...host }, 'This invitation no longer works'],
        [{ status: 'suspended', ...host }, "Nordlys can't add people right now"],
    ])('says what happened to a link that no longer lets in', async (invitation, text) => {
        await show(invitation)
        expect(container.textContent).toContain(text)
        expect(container.querySelector('button')).toBeNull()
    })

    it('can be tried again when joining failed', async () => {
        accept.mockResolvedValueOnce({ ok: false, error: 'x', code: 'generic' })
        await show(ready)
        await click(button('Join Nordlys'))
        expect(container.textContent).toContain('Could not join the team')
        await click(button('Try again'))
        expect(router.replace).toHaveBeenCalledWith('/organization')
    })

    it('reads the invitation again when it changed meanwhile', async () => {
        accept.mockResolvedValue({ ok: false, error: 'x', code: 'invitationExpired' })
        await show(ready)
        await click(button('Join Nordlys'))
        expect(router.refresh).toHaveBeenCalledOnce()
        expect(router.replace).not.toHaveBeenCalled()
    })
})
