// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { usePaidAppPoll } from './usePaidAppPoll'

const INTERVAL_MS = 3000
const LIFETIME_MS = INTERVAL_MS * 10

type Options = Parameters<typeof usePaidAppPoll>[1]

let root: Root

function Harness({ waitingFor, options }: { waitingFor: string | null; options: Options }) {
    usePaidAppPoll(waitingFor, options)
    return null
}

function render(waitingFor: string | null, options: Options) {
    act(() => root.render(createElement(Harness, { waitingFor, options })))
}

async function wait(ms: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
    })
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
    vi.useRealTimers()
})

describe('usePaidAppPoll', () => {
    it('asks every interval while something waits, and stops once the poll says it is done', async () => {
        let polls = 0
        const poll = vi.fn(async () => ++polls < 3)
        render('cnx-1', { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, poll })
        await wait(INTERVAL_MS - 1)
        expect(poll).not.toHaveBeenCalled()
        await wait(INTERVAL_MS * 6)
        expect(poll).toHaveBeenCalledTimes(3)
    })

    it('never runs two polls at once, however slow the answer', async () => {
        let answer: (again: boolean) => void = () => undefined
        const poll = vi.fn(() => new Promise<boolean>(resolve => (answer = resolve)))
        render('cnx-1', { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, poll })
        await wait(INTERVAL_MS * 4)
        expect(poll).toHaveBeenCalledTimes(1)
        await act(async () => answer(true))
        await wait(INTERVAL_MS)
        expect(poll).toHaveBeenCalledTimes(2)
    })

    it('keeps asking through a poll that throws', async () => {
        const poll = vi.fn(async () => {
            throw new Error('Failed to fetch')
        })
        render('cnx-1', { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, poll })
        await wait(INTERVAL_MS * 3)
        expect(poll).toHaveBeenCalledTimes(3)
    })

    it('stops at the end of its lifetime, and says so', async () => {
        const poll = vi.fn(async () => true)
        const onExpired = vi.fn()
        render('cnx-1', { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, poll, onExpired })
        await wait(LIFETIME_MS)
        expect(onExpired).toHaveBeenCalledTimes(1)
        const calls = poll.mock.calls.length
        await wait(LIFETIME_MS)
        expect(poll).toHaveBeenCalledTimes(calls)
    })

    it('tells a poll still on its way that the wait is over', async () => {
        let answer: (again: boolean) => void = () => undefined
        let waiting: () => boolean = () => true
        const poll = vi.fn((stillWaiting: () => boolean) => {
            waiting = stillWaiting
            return new Promise<boolean>(resolve => (answer = resolve))
        })
        render('cnx-1', { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, poll })
        await wait(INTERVAL_MS)
        expect(waiting()).toBe(true)
        render(null, { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, poll })
        expect(waiting()).toBe(false)
        await act(async () => answer(true))
        await wait(INTERVAL_MS * 3)
        expect(poll).toHaveBeenCalledTimes(1)
    })

    it('says when the wait turns slow, without stopping it', async () => {
        const poll = vi.fn(async () => true)
        const onSlow = vi.fn()
        render('cnx-1', { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, slowAfterMs: INTERVAL_MS * 2, onSlow, poll })
        await wait(INTERVAL_MS * 2)
        expect(onSlow).toHaveBeenCalledTimes(1)
        await wait(INTERVAL_MS * 2)
        expect(poll.mock.calls.length).toBeGreaterThanOrEqual(3)
    })

    it('stops when the dialog unmounts', async () => {
        const poll = vi.fn(async () => true)
        render('cnx-1', { intervalMs: INTERVAL_MS, lifetimeMs: LIFETIME_MS, poll })
        await wait(INTERVAL_MS)
        act(() => root.unmount())
        root = createRoot(document.createElement('div'))
        await wait(INTERVAL_MS * 5)
        expect(poll).toHaveBeenCalledTimes(1)
    })
})
