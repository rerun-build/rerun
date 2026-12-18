import { fireEvent, render, screen } from '@testing-library/react-native'

import { PausedRoutineLine, RoutineRunLabel, RoutineRunLines } from './RoutineRunLines'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useIsWorkspaceAdmin: () => false }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null }))

const at = (clock: string) => `2026-12-17T${clock}:00.000Z`

// RER-1295: a routine run in its conversation that wrote nothing folds into one line.
describe('RoutineRunLines', () => {
    it('folds the quiet checks, and shows their times and the next one on a tap', async () => {
        await render(<RoutineRunLines lines={[{ kind: 'quiet', key: 'q', runs: [at('09:40'), at('09:50')], next: at('10:00') }]} />)
        expect(screen.getByText(/^Checked 2 times · nothing new · /)).toBeTruthy()
        expect(screen.queryByText(/^Next at /)).toBeNull()
        fireEvent.press(screen.getByText(/^Checked 2 times/))
        expect(await screen.findByText(/^Next at /)).toBeTruthy()
    })

    it('says when a single check ran', async () => {
        await render(<RoutineRunLines lines={[{ kind: 'quiet', key: 'q', runs: [at('09:40')], next: null }]} />)
        expect(screen.getByText(/^Checked at .+ · nothing new$/)).toBeTruthy()
    })

    it('tells a failed run, when it is tried again, and why on a tap', async () => {
        await render(<RoutineRunLines lines={[{ kind: 'failed', key: 'f', at: at('11:10'), next: at('11:20'), error: 'Gmail stopped answering: the support connection expired.' }]} />)
        expect(screen.getByText(/^Run at .+ failed · retrying at /)).toBeTruthy()
        fireEvent.press(screen.getByText(/failed/))
        expect(await screen.findByText(/Gmail stopped answering/)).toBeTruthy()
    })
})

describe('RoutineRunLabel', () => {
    it('names the routine over what it wrote, and opens its prompt', async () => {
        const onOpen = jest.fn()
        await render(<RoutineRunLabel name="AppSumo refund requests" at={at('10:40')} running={false} onOpen={onOpen} />)
        fireEvent.press(screen.getByText('AppSumo refund requests'))
        expect(onOpen).toHaveBeenCalled()
    })

    it('says it is checking while the run goes', async () => {
        await render(<RoutineRunLabel name="AppSumo refund requests" at={at('10:40')} running onOpen={() => {}} />)
        expect(screen.getByText('Checking…')).toBeTruthy()
    })
})

describe('PausedRoutineLine', () => {
    it('ends the conversation on the paused routine', async () => {
        await render(<PausedRoutineLine name="AppSumo refund requests" />)
        expect(screen.getByText('Paused')).toBeTruthy()
    })
})
