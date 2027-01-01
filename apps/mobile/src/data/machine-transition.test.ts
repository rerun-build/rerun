import type { MachineHealthView } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'

import { AWAY_REFRESH_MS, reportMachineHealth, useMachineBack, useMachineBackup, useMachineReadEvery, useMachineTransition, useMachineWelcome } from './machine-transition'

jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: { workspace: { id: 7 } }, session: null }) }))
jest.mock('@/api/machine', () => ({ fetchMachineHealth: jest.fn() }))

const updating = { kind: 'updating' as const, minutesLeft: 3, progress: 0.4 }
const restarting = { kind: 'restarting' as const, minutesLeft: null, progress: null }
const saturated = { kind: 'saturated' as const, diskLevel: null, diskUsedGib: null, diskGib: null, memoryLimitGb: null }

// The next read of a screen's poll, never in the same moment as the one before.
async function read(view: MachineHealthView, workspaceId = 7) {
    await act(async () => {
        jest.advanceTimersByTime(AWAY_REFRESH_MS)
        reportMachineHealth(workspaceId, view)
    })
}

describe('the machine of the workspace on the phone', () => {
    beforeEach(async () => {
        jest.useFakeTimers()
        await read({ alert: null, transition: null }, 99)
    })

    afterEach(() => jest.useRealTimers())

    it('shows an update at once, then says the machine is back for a moment', async () => {
        const { result } = await renderHook(() => ({ transition: useMachineTransition(), back: useMachineBack() }))
        await read({ alert: null, transition: updating })
        expect(result.current).toEqual({ transition: updating, back: false })
        await read({ alert: null, transition: null })
        expect(result.current).toEqual({ transition: null, back: true })
        await act(async () => jest.advanceTimersByTime(5_000))
        expect(result.current.back).toBe(false)
    })

    it('follows a backup while the machine answers, reads faster meanwhile, then says it is done for a moment', async () => {
        const { result } = await renderHook(() => ({ backup: useMachineBackup(), away: useMachineTransition(), every: useMachineReadEvery(60_000) }))
        await read({ alert: null, transition: null, backup: { done: false, minutesLeft: 3, progress: 0.4 } })
        expect(result.current).toEqual({ backup: { minutesLeft: 3, progress: 0.4 }, away: null, every: AWAY_REFRESH_MS })
        await read({ alert: null, transition: null, backup: { done: true, minutesLeft: null, progress: null } })
        expect(result.current.backup).toBe('done')
        await act(async () => jest.advanceTimersByTime(4_000))
        expect(result.current).toEqual({ backup: null, away: null, every: 60_000 })
        await read({ alert: null, transition: null, backup: { done: true, minutesLeft: null, progress: null } })
        expect(result.current.backup).toBeNull()
    })

    it('waits for a second silent read before it says the machine is restarting, and reads faster meanwhile', async () => {
        const { result } = await renderHook(() => ({ transition: useMachineTransition(), every: useMachineReadEvery(60_000) }))
        await read({ alert: null, transition: null })
        expect(result.current.every).toBe(60_000)
        await read({ alert: null, transition: restarting })
        expect(result.current).toEqual({ transition: null, every: AWAY_REFRESH_MS })
        await read({ alert: null, transition: restarting })
        expect(result.current.transition).toEqual(restarting)
    })

    it('counts two screens reading the same moment as one read', async () => {
        const { result } = await renderHook(() => useMachineTransition())
        await read({ alert: null, transition: restarting })
        await act(async () => reportMachineHealth(7, { alert: null, transition: restarting }))
        expect(result.current).toBeNull()
    })

    it('follows a workspace waking from its sleep at every read, and leaves the welcome to say it is back', async () => {
        const restoring = { kind: 'restoring' as const, minutesLeft: null, progress: null }
        const { result } = await renderHook(() => ({ welcome: useMachineWelcome(), transition: useMachineTransition(), back: useMachineBack() }))
        await read({ alert: null, transition: restoring, welcome: 'machine' })
        expect(result.current).toEqual({ welcome: 'machine', transition: restoring, back: false })
        await act(async () => reportMachineHealth(7, { alert: null, transition: restoring, welcome: 'agents' }))
        expect(result.current.welcome).toBe('agents')
        await act(async () => reportMachineHealth(7, { alert: null, transition: null }))
        expect(result.current).toEqual({ welcome: null, transition: null, back: false })
    })

    it('does not go back to the restore when the machine is slow to answer right after the welcome', async () => {
        const restoring = { kind: 'restoring' as const, minutesLeft: null, progress: null }
        const { result } = await renderHook(() => ({ welcome: useMachineWelcome(), transition: useMachineTransition() }))
        await read({ alert: null, transition: restoring, welcome: 'agents' })
        await read({ alert: null, transition: restarting })
        expect(result.current).toEqual({ welcome: null, transition: null })
        await read({ alert: null, transition: restarting })
        expect(result.current.transition).toEqual(restarting)
    })

    it('does not say a machine that turned saturated is back', async () => {
        const { result } = await renderHook(() => useMachineBack())
        await read({ alert: null, transition: updating })
        await read({ alert: saturated, transition: null })
        expect(result.current).toBe(false)
    })

    it('reads nothing away from a hub that predates the transition', async () => {
        const { result } = await renderHook(() => useMachineTransition())
        await read({ alert: null })
        expect(result.current).toBeNull()
    })
})
