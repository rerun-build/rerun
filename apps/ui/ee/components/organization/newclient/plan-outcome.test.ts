import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const read = vi.hoisted(() => vi.fn())
vi.mock('@/ee/actions/organization-start.actions', () => ({ readOrganizationCheckoutAction: read }))

import { awaitPlanOutcome, SLOW_AFTER_MS } from './plan-outcome'

const CLIENT = { ok: true, state: 'ready', client: { state: 'created', workspaceId: 9, name: 'Acme', invited: [], inviteUrl: null, creditFailed: false } }
const wait = (confirmed: boolean) => {
    const left = new AbortController()
    const onSlow = vi.fn()
    return { left, onSlow, outcome: awaitPlanOutcome('cs_1', { confirmed, signal: left.signal, onSlow }) }
}

beforeEach(() => {
    vi.useFakeTimers()
    read.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('what a payment led to', () => {
    it('asks until the client is there, through an answer that never came', async () => {
        read.mockResolvedValueOnce({ ok: true, state: 'pending' }).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(CLIENT)
        const { outcome } = wait(true)
        await vi.advanceTimersByTimeAsync(4_000)
        expect(await outcome).toMatchObject({ state: 'ready', client: { workspaceId: 9 } })
        expect(read).toHaveBeenCalledTimes(3)
    })

    it('reads an open session as left, unless Stripe just confirmed it', async () => {
        read.mockResolvedValue({ ok: true, state: 'canceled', workspaces: 5 })
        expect(await wait(false).outcome).toMatchObject({ state: 'canceled' })
        read.mockReset().mockResolvedValueOnce({ ok: true, state: 'canceled', workspaces: 5 }).mockResolvedValue(CLIENT)
        const { outcome } = wait(true)
        await vi.advanceTimersByTimeAsync(2_000)
        expect(await outcome).toMatchObject({ state: 'ready' })
    })

    it('says when it is slow, keeps asking, and stops with the page', async () => {
        read.mockResolvedValue({ ok: false, code: 'generic' })
        const { outcome, onSlow, left } = wait(true)
        await vi.advanceTimersByTimeAsync(SLOW_AFTER_MS)
        expect(onSlow).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(20_000)
        expect(onSlow).toHaveBeenCalled()
        left.abort()
        await vi.advanceTimersByTimeAsync(10_000)
        expect(await outcome).toBeNull()
    })
})
