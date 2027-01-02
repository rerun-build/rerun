import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/app/api/_services/remote-computers.service', async () => {
    class ComputerConnectError extends Error {
        constructor(
            readonly reason: string,
            readonly status: number,
        ) {
            super(reason)
        }
    }
    return { ComputerConnectError }
})
vi.mock('@/app/api/_services/remote-computer-admin.service', () => ({ syncComputerAdmin: vi.fn() }))

const { ComputerConnectError } = await import('@/app/api/_services/remote-computers.service')
const { syncComputerAdmin } = await import('@/app/api/_services/remote-computer-admin.service')
const { POST } = await import('./route')

const REPORT = { ready: true, on: false, until: null, applied: 0 }
const call = (token: string | null, body: unknown = REPORT) => POST(new Request('http://hub/api/remote-computers/admin', { method: 'POST', headers: token === null ? {} : { authorization: `Bearer ${token}` }, body: typeof body === 'string' ? body : JSON.stringify(body) }))

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(syncComputerAdmin).mockResolvedValue({ order: null })
})

describe('POST /api/remote-computers/admin', () => {
    it('answers the order that waits for the computer, never cached', async () => {
        const order = { change: 3, on: true, until: '2027-01-02T22:59:00.000Z', ageMs: 1_200 }
        vi.mocked(syncComputerAdmin).mockResolvedValue({ order })
        const res = await call('rrn_computer_one')
        expect([res.status, await res.json()]).toEqual([200, { order }])
        expect(res.headers.get('cache-control')).toBe('no-store')
        expect(syncComputerAdmin).toHaveBeenCalledWith('rrn_computer_one', REPORT)
    })

    it('refuses a request with no token, or an oversized one', async () => {
        expect((await call(null)).status).toBe(401)
        expect((await call('x'.repeat(201))).status).toBe(401)
        expect(syncComputerAdmin).not.toHaveBeenCalled()
    })

    it('refuses a report it cannot read, or one too big', async () => {
        for (const body of ['not json', { ...REPORT, applied: -1 }, { ...REPORT, until: 'tonight' }, { ...REPORT, padding: 'x'.repeat(5_000) }]) expect((await call('rrn_computer_two', body)).status).toBe(400)
        expect(syncComputerAdmin).not.toHaveBeenCalled()
    })

    it('passes on no more than it knows, were the computer to send its password', async () => {
        await call('rrn_computer_three', { ...REPORT, password: 'hunter2' })
        expect(syncComputerAdmin).toHaveBeenCalledWith('rrn_computer_three', REPORT)
    })

    it('says why it refused', async () => {
        vi.mocked(syncComputerAdmin).mockRejectedValueOnce(new ComputerConnectError('revoked', 401))
        const revoked = await call('rrn_computer_four')
        expect([revoked.status, await revoked.json()]).toEqual([401, { error: 'revoked' }])
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(syncComputerAdmin).mockRejectedValueOnce(new Error('db down'))
        expect((await call('rrn_computer_four')).status).toBe(500)
    })

    it('slows down a token that asks too often, far above what a coworker at work does', async () => {
        const statuses: number[] = []
        for (let i = 0; i < 121; i++) statuses.push((await call('rrn_computer_loop')).status)
        expect(statuses.filter(status => status === 429)).toHaveLength(1)
        expect(statuses[120]).toBe(429)
    })
})
