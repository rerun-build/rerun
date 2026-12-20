// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

type BillingState = ReturnType<typeof import('@/stores/billing.store').useBillingStore.getState>

const state = vi.hoisted(() => ({
    params: new URLSearchParams(),
    session: { workspace: { id: 1, organization_id: null as string | null } as object | null, loading: false },
    canRefer: true,
}))

vi.mock('next/navigation', () => ({ useSearchParams: () => state.params }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => state.session }))
vi.mock('@/app/api/_actions/apps.actions', () => ({ settleSlotsCheckoutAction: vi.fn() }))
vi.mock('@rerun/cloud/apps.client', () => ({ usePaidAppsStore: { getState: () => ({ openApp: vi.fn() }) } }))
vi.mock('@/hooks/useCanRefer', () => ({ useCanRefer: () => state.canRefer }))

const { useBillingLinks } = await import('./useBillingLinks')
const { useBillingStore } = await import('@/stores/billing.store')
const { useSettingsStore } = await import('@/stores/settings.store')

const settle = vi.fn(() => Promise.resolve())
const machineCheckout = { param: 'machine_session', settle }

let root: Root
let openBilling: Mock<BillingState['openBilling']>

function Probe() {
    useBillingLinks(machineCheckout)
    return null
}

const render = () => act(() => root.render(createElement(Probe)))

// Realtime hands a new workspace object on every update of its row, while the router may still read
// the URL the effect already cleaned (RER-1096).
async function workspaceUpdatedByRealtime() {
    state.session = { ...state.session, workspace: { ...state.session.workspace } }
    await act(async () => root.render(createElement(Probe)))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    state.session = { workspace: { id: 1, organization_id: null }, loading: false }
    state.canRefer = true
    useSettingsStore.setState({ open: false, page: null })
    settle.mockClear()
    openBilling = vi.fn<BillingState['openBilling']>()
    useBillingStore.setState({ openBilling })
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
    vi.restoreAllMocks()
})

describe('back from the Checkout of a lifetime machine size', () => {
    it('settles and opens billing once, however often the workspace row changes', async () => {
        state.params = new URLSearchParams('billing=1&machine_session=cs_1')
        render()
        for (let i = 0; i < 3; i += 1) await workspaceUpdatedByRealtime()
        expect(settle).toHaveBeenCalledOnce()
        expect(settle).toHaveBeenCalledWith('cs_1')
        expect(openBilling).toHaveBeenCalledOnce()
        expect(openBilling).toHaveBeenCalledWith('machine', 'machine_checkout')
    })

    it('waits for the session to load, then settles and opens billing once', async () => {
        state.session = { ...state.session, loading: true }
        state.params = new URLSearchParams('billing=1&machine_session=cs_1')
        render()
        expect(settle).not.toHaveBeenCalled()
        expect(openBilling).not.toHaveBeenCalled()
        state.session = { ...state.session, loading: false }
        await act(async () => root.render(createElement(Probe)))
        expect(settle).toHaveBeenCalledOnce()
        expect(settle).toHaveBeenCalledWith('cs_1')
        expect(openBilling).toHaveBeenCalledOnce()
        expect(openBilling).toHaveBeenCalledWith('machine', 'machine_checkout')
    })
})

describe('a link of an email that opens billing', () => {
    it('opens billing once, however often the workspace row changes', async () => {
        state.params = new URLSearchParams('billing=1')
        render()
        for (let i = 0; i < 3; i += 1) await workspaceUpdatedByRealtime()
        expect(settle).not.toHaveBeenCalled()
        expect(openBilling).toHaveBeenCalledOnce()
        expect(openBilling).toHaveBeenCalledWith(undefined, 'email_link')
    })

    it('opens billing again for the same link followed later, once the first one is gone', async () => {
        state.params = new URLSearchParams('billing=1')
        render()
        state.params = new URLSearchParams()
        render()
        state.params = new URLSearchParams('billing=1')
        render()
        expect(openBilling).toHaveBeenCalledTimes(2)
    })

    it('opens Invite a friend from the referral email', async () => {
        state.params = new URLSearchParams('billing=referrals')
        render()
        await workspaceUpdatedByRealtime()
        expect(useSettingsStore.getState().page).toBe('invite')
        expect(openBilling).not.toHaveBeenCalled()
    })

    it('opens billing from the referral email once the workspace can no longer refer', async () => {
        state.canRefer = false
        state.params = new URLSearchParams('billing=referrals')
        render()
        await workspaceUpdatedByRealtime()
        expect(useSettingsStore.getState().page).toBeNull()
        expect(openBilling).toHaveBeenCalledExactlyOnceWith(undefined, 'email_link')
    })

    it('opens nothing in a workspace an organization runs', async () => {
        state.session = { ...state.session, workspace: { id: 1, organization_id: 'org' } }
        state.params = new URLSearchParams('billing=1&machine_session=cs_1')
        render()
        await workspaceUpdatedByRealtime()
        expect(settle).not.toHaveBeenCalled()
        expect(openBilling).not.toHaveBeenCalled()
    })
})
