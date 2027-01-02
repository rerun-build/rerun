import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteAdminOrder, RemoteAdminReport } from '@rerun/contracts'
import { RemoteAdmin, type RemoteAdminSettings } from '../src/main/remote-computer/remote-admin'

// RER-2121: Admin commands lent from another device. The hub is a list of orders by token.

const NOW = Date.parse('2027-01-02T20:00:00.000Z')
const HOUR = 60 * 60_000
const at = (ms: number) => new Date(NOW + ms).toISOString()
const links = [
    { computerId: 'a', hubOrigin: 'https://hub.test', token: 'token-a' },
    { computerId: 'b', hubOrigin: 'https://hub.test', token: 'token-b' },
]

let orders: Record<string, RemoteAdminOrder>
let reports: { token: string; report: RemoteAdminReport }[]
let hubDown: boolean
let saved: RemoteAdminSettings | undefined
let switchedOn: boolean
let password: boolean
let admin: RemoteAdmin
const onChange = vi.fn()

const order = (change: number, on: boolean, until: string | null = null, ageMs = 0): RemoteAdminOrder => ({ change, on, until, ageMs })

beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
    orders = {}
    reports = []
    hubDown = false
    saved = undefined
    switchedOn = false
    password = true
    onChange.mockReset()
    admin = new RemoteAdmin({
        links: () => links,
        switchedOn: () => switchedOn,
        hasPassword: () => password,
        forgetPassword: () => (password = false),
        read: () => saved,
        save: settings => (saved = settings),
        onChange,
        fetch: (async (_url: string, init: RequestInit) => {
            if (hubDown) throw new Error('offline')
            const token = (init.headers as Record<string, string>).authorization.replace('Bearer ', '')
            const report = JSON.parse(init.body as string) as RemoteAdminReport
            reports.push({ token, report })
            const waiting = orders[token]
            return Response.json({ order: waiting && waiting.change > report.applied ? waiting : null })
        }) as unknown as typeof fetch,
    })
})

afterEach(() => {
    admin.stop()
    vi.useRealTimers()
})

describe('an order from another device', () => {
    it('lends sudo to the workspace it was given in, and to no other', async () => {
        admin.allowRemote(true)
        orders['token-a'] = order(1, true, at(HOUR))
        expect(await admin.sync('a')).toEqual({ on: true })
        expect(await admin.sync('b')).toEqual({ on: false })
        expect(admin.lent()).toEqual({ a: { until: at(HOUR) } })
        expect(reports.filter(({ token }) => token === 'token-a').at(-1)?.report).toEqual({ ready: true, on: true, until: at(HOUR), applied: 1 })
    })

    it('is refused until the person said yes to their other devices here, and reported as such', async () => {
        orders['token-a'] = order(1, true)
        expect(await admin.sync('a')).toEqual({ on: false })
        expect(reports.at(-1)?.report).toEqual({ ready: false, on: false, until: null, applied: 1 })
        admin.allowRemote(true)
        expect(await admin.sync('a')).toEqual({ on: false })
    })

    it('is refused without a password', async () => {
        admin.allowRemote(true)
        password = false
        orders['token-a'] = order(1, true)
        expect(await admin.sync('a')).toEqual({ on: false })
    })

    it('is refused when given while a coworker drove the screen, even if read after', async () => {
        admin.allowRemote(true)
        await vi.advanceTimersByTimeAsync(1_000)
        admin.screenDriven(true)
        await vi.advanceTimersByTimeAsync(10_000)
        admin.screenDriven(false)
        await vi.advanceTimersByTimeAsync(5_000)
        orders['token-a'] = order(1, true, null, 8_000)
        expect(await admin.sync('a')).toEqual({ on: false })
        orders['token-a'] = order(2, true, null, 1_000)
        expect(await admin.sync('a')).toEqual({ on: true })
    })

    it('turns off even while a coworker drives the screen, or once no longer allowed', async () => {
        switchedOn = true
        admin.screenDriven(true)
        orders['token-a'] = order(1, false)
        expect(await admin.sync('a')).toEqual({ on: false })
        expect(await admin.sync('b')).toEqual({ on: true })
    })

    it('ends on its own while the hub is out of reach', async () => {
        admin.allowRemote(true)
        orders['token-a'] = order(1, true, at(HOUR))
        await admin.sync('a')
        hubDown = true
        onChange.mockClear()
        await vi.advanceTimersByTimeAsync(HOUR + 10)
        expect(admin.lent()).toEqual({})
        expect(onChange).toHaveBeenCalled()
        expect(await admin.sync('a')).toEqual({ on: false })
    })

    it('counts for nothing while the hub cannot confirm it, unlike the switch of this computer', async () => {
        admin.allowRemote(true)
        orders['token-a'] = order(1, true)
        await admin.sync('a')
        switchedOn = true
        hubDown = true
        expect(await admin.sync('a')).toEqual({ on: false, unchecked: true })
        expect(await admin.sync('b')).toEqual({ on: true })
    })

    it('gives nothing to a signal with no order behind it', async () => {
        admin.allowRemote(true)
        expect(await admin.sync('a')).toEqual({ on: false })
        expect(await admin.sync('unknown')).toEqual({ on: false })
    })
})

describe('the switch of this computer', () => {
    it('stands over an older order, and yields to a later one', async () => {
        admin.allowRemote(true)
        orders['token-a'] = order(1, true)
        await admin.sync('a')
        await vi.advanceTimersByTimeAsync(60_000)
        admin.switched()
        expect(admin.lent()).toEqual({})
        orders['token-a'] = order(2, true, null, 90_000)
        expect(await admin.sync('a')).toEqual({ on: false })
        orders['token-a'] = order(3, true)
        expect(await admin.sync('a')).toEqual({ on: true })
        expect(admin.shownOn()).toBe(true)
    })

    it('ends what was turned on from elsewhere once the other devices are no longer allowed, and keeps what was turned off', async () => {
        switchedOn = true
        admin.allowRemote(true)
        orders['token-a'] = order(1, true, at(HOUR))
        orders['token-b'] = order(1, false)
        await admin.sync('a')
        await admin.sync('b')
        switchedOn = false
        admin.allowRemote(false)
        expect(admin.lent()).toEqual({})
        expect(admin.remoteAllowed).toBe(false)
        switchedOn = true
        password = true
        expect(admin.lent()).toEqual({ a: { until: null } })
    })

    it('forgets the password once neither this computer nor another device can use it', async () => {
        switchedOn = true
        admin.allowRemote(true)
        admin.allowRemote(false)
        expect(password).toBe(true)

        admin.allowRemote(true)
        switchedOn = false
        onChange.mockImplementation(() => expect(password).toBe(false))
        admin.allowRemote(false)
        expect(onChange).toHaveBeenCalled()
        await admin.sync('a')
        expect(reports.at(-1)?.report).toMatchObject({ ready: false, on: false })
    })

    it('forgets a workspace that was unlinked', async () => {
        admin.allowRemote(true)
        orders['token-a'] = order(1, true)
        await admin.sync('a')
        admin.forgetLink('a')
        expect(saved?.links).toEqual({})
    })
})
