import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { act, render } from '@testing-library/react-native'

import { hangUpCall, joinCall, publishCall, readCalls } from '@/call/active-call'
import type { CallSession, CallState } from '@/call/session'

import { CarHost, CarSignedOut } from './CarHost'

type Handler = (event?: unknown) => void
const mockHandlers = new Map<string, Set<Handler>>()
const mockCar = {
    isConnected: () => true,
    setStack: jest.fn(),
    showAlert: jest.fn(),
    setFace: jest.fn(async () => true),
    addListener: (name: string, handler: Handler) => {
        const handlers = mockHandlers.get(name) ?? new Set<Handler>()
        handlers.add(handler)
        mockHandlers.set(name, handlers)
        return { remove: () => handlers.delete(handler) }
    },
}
jest.mock('./car-play', () => ({
    get CarPlay() {
        return mockCar
    },
}))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: { workspace: { id: 7 } } }) }))
jest.mock('@/data/useForemanName', () => ({ useChiefOfStaff: () => true, foremanLabel: (name: string | null) => name ?? 'Chief of Staff' }))
jest.mock('@/data/local-cache', () => ({ cachedForeman: () => ({ read: () => null }) }))
const mockAgents = [{ id: 'scout', name: 'Scout', disabledAt: null }]
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => mockAgents }))
jest.mock('@/components/ui/CoworkerFace', () => ({ CoworkerFace: () => null }))
jest.mock('@/call/call-prefs', () => ({ useCallPrefs: () => ({ carRecents: [] }), rememberCarCall: () => {} }))
jest.mock('use-intl', () => ({ useTranslations: () => (key: string, values?: Record<string, string>) => (values ? `${key} ${values.name}` : key) }))

async function fromTheCar(name: string, event?: unknown) {
    await act(async () => mockHandlers.get(name)?.forEach(handler => handler(event)))
}

const STATE: CallState = { phase: 'listening', heard: '', saying: '', spokenWords: 0, tool: null, problem: null, pickedUpAt: 1, muted: false }

// The session the app's call host would have started for the call the car placed.
async function pickUp(state: Partial<CallState> = {}, waitingOnPhone = false) {
    const snapshot = { ...STATE, ...state }
    const session = { subscribe: () => () => {}, getSnapshot: () => snapshot, setMuted: () => {} } as unknown as CallSession
    await act(async () => publishCall({ id: readCalls().placed!.id, session, waitingOnPhone }))
}

const lastAlert = () => mockCar.showAlert.mock.calls.at(-1)?.[0]

beforeEach(() => {
    mockCar.showAlert.mockClear()
    mockCar.setStack.mockClear()
})

afterEach(async () => {
    await act(async () => hangUpCall())
})

describe('the car', () => {
    it('calls the Chief of Staff, and leaves a call the phone placed over it going', async () => {
        const { unmount } = await render(<CarHost />)
        expect(readCalls().placed?.agentId).toBe(FOREMAN_AGENT_ID)

        await act(async () => {
            joinCall('phone', 'scout', 'Scout')
        })
        expect(readCalls().placed).toMatchObject({ agentId: 'scout', viewers: new Set(['phone']) })
        await unmount()
    })

    it('hangs up when the list of coworkers opens over the call, or another app of the car comes to the front', async () => {
        const { unmount } = await render(<CarHost />)
        await fromTheCar('button', { id: 'coworkers' })
        expect(readCalls().placed).toBeNull()

        await fromTheCar('pick', { id: 'scout' })
        expect(readCalls().placed?.agentId).toBe('scout')
        await fromTheCar('background')
        expect(readCalls().placed).toBeNull()
        await unmount()
    })

    it('shows a second approval of the same call once the first one was closed', async () => {
        const { unmount } = await render(<CarHost />)
        await pickUp({}, true)
        expect(lastAlert()).toMatchObject({ title: `car.waitingOnPhone Chief of Staff` })

        await fromTheCar('alertDone')
        expect(lastAlert()).toBeNull()
        await pickUp({}, false)
        await pickUp({}, true)
        expect(lastAlert()).toMatchObject({ title: `car.waitingOnPhone Chief of Staff` })
        await unmount()
    })

    it('says when speech recognition stopped, instead of showing a call that listens', async () => {
        const { unmount } = await render(<CarHost />)
        await pickUp({ phase: 'blocked', problem: 'recognitionFailed' })
        expect(lastAlert()).toMatchObject({ title: 'call.recognitionFailed' })
        await unmount()
    })
})

describe('the car of a phone that cannot call', () => {
    it('asks to sign in on the phone only while the app cannot call, and takes the sentence back after', async () => {
        const { rerender, unmount } = await render(<CarSignedOut blocked={false} />)
        expect(mockCar.showAlert).not.toHaveBeenCalled()

        await rerender(<CarSignedOut blocked />)
        expect(lastAlert()).toMatchObject({ title: 'car.signedOut' })
        await rerender(<CarSignedOut blocked={false} />)
        expect(lastAlert()).toBeNull()
        await unmount()
    })
})
