// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ status: null as string | null, startPending: vi.fn(async () => {}) }))

vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 7, subscription_status: mocks.status } }) }))
vi.mock('@/lib/onboarding/useStartPending', () => ({ useStartPending: () => mocks.startPending }))

const { PostPaymentDialog } = await import('./PostPaymentDialog')
const { useOnboardingStore } = await import('@/stores/onboarding.store')

let root: Root
const onOpenChange = vi.fn()

async function draw(status: string | null) {
    mocks.status = status
    await act(async () => root.render(createElement(PostPaymentDialog, { open: true, onOpenChange })))
    return document.body.textContent ?? ''
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    const host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
})

afterEach(async () => {
    await act(async () => root.unmount())
    useOnboardingStore.getState().clearPendingShareLink()
    document.body.innerHTML = ''
})

describe('the dialog a payment comes back to', () => {
    it('offers to start what is parked', async () => {
        useOnboardingStore.getState().setPendingShareLink('token')
        expect(await draw('active')).toContain("You're all set")
        expect(onOpenChange).not.toHaveBeenCalled()
    })

    it('steps aside once a share link has reopened its own card', async () => {
        useOnboardingStore.getState().setPendingShareLink('token')
        await draw('active')
        await act(async () => useOnboardingStore.getState().clearPendingShareLink())
        expect(onOpenChange).toHaveBeenCalledWith(false)
        expect(await draw('active')).not.toContain("You're all set")
    })

    it('waits for the plan, then steps aside, when the card reopened before Stripe confirmed', async () => {
        expect(await draw(null)).toContain('Finalizing your subscription')
        expect(onOpenChange).not.toHaveBeenCalled()
        await draw('active')
        expect(onOpenChange).toHaveBeenCalledWith(false)
    })
})
