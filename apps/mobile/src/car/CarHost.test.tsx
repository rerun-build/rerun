import { CALL_SESSION_TITLE, FOREMAN_AGENT_ID, type Conversation } from '@rerun/contracts'
import { act, render } from '@testing-library/react-native'

import { hangUpCall, joinCall, publishCall, readCalls } from '@/call/active-call'
import type { CallSession, CallState } from '@/call/session'

import { CarHost, CarSignedOut } from './CarHost'
import type { CarEntry } from './car-play'
import { NEW_CONVERSATION } from './car-screens'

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
const mockRemember = jest.fn()
const mockAgents = [{ id: 'scout', name: 'Scout', disabledAt: null }]
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => mockAgents }))
const conversation = (id: string, over: Partial<Conversation> = {}) => ({ id, agentId: 'scout', title: id, status: 'idle', kind: 'thread', updatedAt: new Date().toISOString(), ...over }) as Conversation
const mockList = { state: 'ready', conversations: [] as Conversation[], reload: jest.fn(), loadOlder: jest.fn() }
jest.mock('@/data/useWorkspaceConversations', () => ({ useWorkspaceConversations: () => mockList }))
jest.mock('@/lib/time', () => ({ useTimeAgo: () => (minutes: number) => `${minutes}m` }))
jest.mock('@/components/ui/CoworkerFace', () => ({ CoworkerFace: () => null }))
jest.mock('@/call/call-prefs', () => ({ useCallPrefs: () => ({ carRecents: [] }), rememberCarCall: (id: string) => mockRemember(id) }))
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

const lastStack = () => mockCar.setStack.mock.calls.at(-1)?.[0] as CarEntry[]
const lastKeys = () => lastStack().map(entry => entry.key)
const lastRows = () => lastStack().flatMap(({ screen }) => (screen.kind === 'list' ? screen.sections.flatMap(section => section.items) : []))

const lastAlert = () => mockCar.showAlert.mock.calls.at(-1)?.[0]

beforeEach(() => {
    mockCar.showAlert.mockClear()
    mockCar.setStack.mockClear()
    mockRemember.mockClear()
    mockList.state = 'ready'
    mockList.conversations = []
    mockList.loadOlder.mockClear()
})

afterEach(async () => {
    await act(async () => hangUpCall())
})

describe('the car', () => {
    it('opens on the coworkers without calling anyone', async () => {
        const { unmount } = await render(<CarHost />)
        expect(readCalls().placed).toBeNull()
        expect(lastKeys()).toEqual(['home'])
        expect(lastRows().map(row => row.name)).toEqual(['Chief of Staff', 'Scout'])

        await fromTheCar('pick', { id: FOREMAN_AGENT_ID })
        expect(lastKeys()).toEqual(['home', `conversations:${FOREMAN_AGENT_ID}`])
        expect(readCalls().placed).toBeNull()
        expect(mockRemember).not.toHaveBeenCalled()
        await unmount()
    })

    it('calls in the conversation tapped, once, and comes back to the conversations when hung up', async () => {
        mockList.conversations = [conversation('leads'), conversation('older')]
        const { unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: 'scout' })
        await act(async () => mockHandlers.get('pick')?.forEach(handler => [handler({ id: 'leads' }), handler({ id: 'leads' })]))
        expect(readCalls().placed).toMatchObject({ agentId: 'scout', name: 'Scout', sessionId: 'leads' })
        expect(mockRemember.mock.calls).toEqual([['scout']])
        expect(lastKeys()).toEqual(['home', 'conversations:scout', 'call:scout'])

        await fromTheCar('button', { id: 'end' })
        expect(readCalls().placed).toBeNull()
        expect(lastKeys()).toEqual(['home', 'conversations:scout'])
        await unmount()
    })

    it('starts a new conversation while the others could not be read', async () => {
        mockList.state = 'error'
        const { unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: 'scout' })
        await fromTheCar('pick', { id: NEW_CONVERSATION })
        expect(readCalls().placed).toMatchObject({ agentId: 'scout', sessionId: null })
        await unmount()
    })

    it('leaves out General, names a past call by what was last said, and looks further back for a quiet coworker', async () => {
        mockList.conversations = [conversation('general', { kind: 'general' })]
        const { rerender, unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: 'scout' })
        expect(mockList.loadOlder).toHaveBeenCalled()
        expect(lastRows().map(row => row.id)).not.toContain('general')

        mockList.conversations = [conversation('call', { title: CALL_SESSION_TITLE, lastMessage: { text: 'Two leads left.', mine: false } })]
        await rerender(<CarHost />)
        expect(lastRows().at(-1)).toMatchObject({ id: 'call', name: 'Two leads left.' })
        await unmount()
    })

    it('does not call in a conversation that waits for an answer, or that its coworker works in', async () => {
        mockList.conversations = [conversation('approve', { status: 'awaiting_approval' }), conversation('busy', { status: 'working' })]
        const { unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: 'scout' })
        await fromTheCar('pick', { id: 'approve' })
        expect(lastAlert()).toMatchObject({ title: 'car.waitingOnPhone Scout' })
        await fromTheCar('alertDone')
        expect(lastAlert()).toBeNull()

        await fromTheCar('pick', { id: 'busy' })
        expect(lastAlert()).toMatchObject({ title: 'car.stillWorking Scout' })
        expect(readCalls().placed).toBeNull()
        await unmount()
    })

    it('hangs up when the car goes back, or another app of the car comes to the front', async () => {
        const { unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: 'scout' })
        await fromTheCar('pick', { id: NEW_CONVERSATION })
        await fromTheCar('popped', { depth: 2 })
        expect(readCalls().placed).toBeNull()

        await fromTheCar('pick', { id: NEW_CONVERSATION })
        expect(readCalls().placed).not.toBeNull()
        await fromTheCar('background')
        expect(readCalls().placed).toBeNull()

        await fromTheCar('popped', { depth: 1 })
        expect(lastKeys()).toEqual(['home'])
        await unmount()
    })

    it('carries on with the call the phone was on, and follows one hung up there', async () => {
        const id = joinCall('phone', 'scout', 'Scout')
        const { unmount } = await render(<CarHost />)
        expect(readCalls().placed).toMatchObject({ id, viewers: new Set(['phone', 'car']) })
        expect(lastKeys()).toEqual(['home', 'conversations:scout', 'call:scout'])

        await act(async () => hangUpCall())
        expect(lastKeys()).toEqual(['home', 'conversations:scout'])
        await unmount()
    })

    it('leaves a call the phone placed over its own going', async () => {
        const { unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: FOREMAN_AGENT_ID })
        await fromTheCar('pick', { id: NEW_CONVERSATION })
        await act(async () => {
            joinCall('phone', 'scout', 'Scout')
        })
        expect(readCalls().placed).toMatchObject({ agentId: 'scout', viewers: new Set(['phone']) })
        expect(lastKeys()).toEqual(['home', `conversations:${FOREMAN_AGENT_ID}`])
        await unmount()
    })

    it('shows a second approval of the same call once the first one was closed', async () => {
        const { unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: 'scout' })
        await fromTheCar('pick', { id: NEW_CONVERSATION })
        await pickUp({}, true)
        expect(lastAlert()).toMatchObject({ title: 'car.waitingOnPhone Scout' })

        await fromTheCar('alertDone')
        expect(lastAlert()).toBeNull()
        await pickUp({}, false)
        await pickUp({}, true)
        expect(lastAlert()).toMatchObject({ title: 'car.waitingOnPhone Scout' })
        await unmount()
    })

    it('says when speech recognition stopped, instead of showing a call that listens', async () => {
        const { unmount } = await render(<CarHost />)
        await fromTheCar('pick', { id: 'scout' })
        await fromTheCar('pick', { id: NEW_CONVERSATION })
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
