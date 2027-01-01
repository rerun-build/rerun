// @vitest-environment happy-dom
import { DEFAULT_AI_DATA, RERUN_LEVELS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { NewClient } from '@/ee/lib/organizations/new-client'
import { button, submit, type } from '@/ee/test/console-dom'
import { inConsole, overview, workspace } from '@/ee/test/console-screens'

import { NewClientScreen } from './NewClientScreen'

const start = vi.hoisted(() => ({ createClientAction: vi.fn(), createWaitingClientAction: vi.fn(), readOrganizationCheckoutAction: vi.fn(), startPlanCheckoutAction: vi.fn(), resizeOrganizationCheckoutAction: vi.fn(), acceptOrganizationTermsAction: vi.fn() }))
const shared = vi.hoisted(() => ({ planNotStarted: false }))
vi.mock('@/ee/actions/organization-start.actions', () => start)
vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)
vi.mock('../ConsoleProvider', async importOriginal => {
    const real = await importOriginal<typeof import('../ConsoleProvider')>()
    return { ...real, useConsole: () => ({ ...real.useConsole(), ...shared }) }
})
// Stripe's card form does not load here: the checkout says only that it opened.
vi.mock('./TrialCheckout', () => ({ TrialCheckout: ({ trial }: { trial: boolean }) => <p>{trial ? 'the free trial' : 'the plan today'}</p> }))

const PROFILE = { id: 'standard', name: 'Standard', isDefault: true, levels: RERUN_LEVELS, workspaceIds: [] }
const CREATED = { workspaceId: 9, name: 'Globex', invited: ['hank@globex.test'], inviteUrl: null, creditFailed: false }
const SAVED: NewClient = { name: 'Initech', iconUrl: null, invites: [], region: null, aiData: null, aiProfileId: null }

const text = () => document.body.textContent ?? ''
const next = () => submit(document.querySelector('#new-client')!)

type Shown = { waiting?: { client: NewClient; workspaces: number; trialRefused: boolean } | null; returnedFrom?: string | null; workspaces?: ReturnType<typeof workspace>[]; suspended?: boolean; role?: 'owner' | 'admin' }

const open = ({ waiting = null, returnedFrom = null, workspaces = [], suspended, role }: Shown = {}) =>
    inConsole(
        <NewClientScreen
            waiting={waiting}
            regions={[]}
            aiData={DEFAULT_AI_DATA}
            models={{ profiles: [PROFILE], keys: [], monthlyCapUsd: null, customClients: [] }}
            openRouterModels={[]}
            proof={{ reviews: [], sites: [] }}
            returnedFrom={returnedFrom}
        />,
        { shown: overview(workspaces), suspended, role },
    )

const sent = () => {
    const form = start.createClientAction.mock.calls[0]![0] as FormData
    return { client: JSON.parse(String(form.get('client'))), credits: form.get('credits') }
}

beforeEach(() => {
    shared.planNotStarted = false
    for (const action of Object.values(start)) action.mockReset()
    start.createClientAction.mockResolvedValue({ ok: true, client: CREATED })
    start.startPlanCheckoutAction.mockReturnValue(new Promise(() => {}))
    localStorage.clear()
})

describe('a new client on a plan that runs', () => {
    it('is not left without a name', async () => {
        await open()
        await next()
        expect(text()).toContain('Give your client a name.')
        expect(text()).toContain('Who is this workspace for?')
    })

    it('is made on the last step, with the people typed, and says who has the invite', async () => {
        await open()
        await type('#new-client-name', ' Globex ')
        await type('#new-client-email-1', 'Hank@Globex.test')
        await next()
        expect(text()).toContain('Where does it run?')
        await next()
        expect(button('Create and invite')).toBeTruthy()
        await next()
        expect(sent()).toEqual({ client: expect.objectContaining({ name: 'Globex', invites: [{ email: 'hank@globex.test', role: 'admin' }], aiData: null }), credits: null })
        expect(text()).toContain('Globex is ready.')
        expect(text()).toContain('hank@globex.test has the invite')
    })

    it.each(['owner', 'admin'] as const)('follows the default profile, shown but never sent, when nobody picked one (%s)', async role => {
        await open({ role })
        await type('#new-client-name', 'Globex')
        await next()
        await next()
        expect(document.querySelector('[role="radio"][aria-label="Standard"]')?.getAttribute('aria-checked')).toBe('true')
        await next()
        expect(sent().client.aiProfileId).toBeNull()
    })

    it('stays on its step with what was typed when it is refused', async () => {
        start.createClientAction.mockResolvedValue({ ok: false, code: 'regionUnavailable', error: 'Full' })
        await open()
        await type('#new-client-name', 'Globex')
        await next()
        await next()
        await next()
        expect(text()).toContain('Which AI do they get?')
        expect(text()).not.toContain('is ready.')
        expect(start.createClientAction).toHaveBeenCalledOnce()
    })

    it('is not made under a suspended organization', async () => {
        await open({ suspended: true })
        await type('#new-client-name', 'Globex')
        await next()
        await next()
        await next()
        expect(start.createClientAction).not.toHaveBeenCalled()
    })

    it('gives way to the limit once every place is taken', async () => {
        await open({ workspaces: [1, 2, 3].map(id => workspace({ id })) })
        expect(document.querySelector('#new-client')).toBeNull()
    })
})

describe('the first client, which starts the plan', () => {
    beforeEach(() => {
        shared.planNotStarted = true
    })

    it('opens the free trial instead of making the client', async () => {
        await open()
        await type('#new-client-name', 'Globex')
        await next()
        await next()
        expect(button('Create test client')).toBeTruthy()
        await next()
        expect(text()).toContain('the free trial')
        expect(start.createClientAction).not.toHaveBeenCalled()
    })

    it('is taken up where it was left, its card once refused a second trial', async () => {
        await open({ waiting: { client: SAVED, workspaces: 8, trialRefused: true } })
        expect(document.querySelector('#new-client-name')).toBeNull()
        await next()
        expect(text()).toContain('the plan today')
    })
})
