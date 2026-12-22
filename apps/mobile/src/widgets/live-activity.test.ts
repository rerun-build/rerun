import { EMPTY_CREW_WIDGET, type CrewWidgetMember, type CrewWidgetProps } from './crew-props'
import { activityStepOf, endCrewActivity, syncCrewActivity } from './live-activity'

const mockInstance = { update: jest.fn(async () => {}), end: jest.fn(async () => {}) }
const mockInstances: (typeof mockInstance)[] = []
jest.mock('./CrewActivity', () => ({
    __esModule: true,
    default: {
        start: jest.fn(() => {
            mockInstances.push(mockInstance)
            return mockInstance
        }),
        getInstances: () => mockInstances,
    },
}))
// The roster file, in memory.
let mockRoster: string | null = null
jest.mock('expo-widgets', () => ({ widgetsDirectory: 'file:///group/widgets/' }))
jest.mock('expo-file-system', () => ({
    File: class {
        mockPath: string
        constructor(...parts: string[]) {
            this.mockPath = parts.join('')
        }
        get exists() {
            return this.mockPath.endsWith('roster.json') ? mockRoster !== null : true
        }
        async text() {
            return mockRoster ?? ''
        }
        async write(content: string) {
            mockRoster = content
        }
        delete() {
            mockRoster = null
        }
    },
}))

const member = (state: CrewWidgetMember['state'], id: string = state): CrewWidgetMember => ({ id, name: id, state, line: '', badge: '', face: '', url: 'rerun://', since: null })
const crew = (...states: CrewWidgetMember['state'][]): CrewWidgetProps => ({ ...EMPTY_CREW_WIDGET, members: states.map(state => member(state)) })

// `loading`: the hub has not answered the launch's sync yet; `settled` is what it answers once it does.
const mockPush = { permission: 'granted', on: true as boolean | null, loading: false, settled: null as boolean | null }
jest.mock('@/notifications/push', () => {
    const snapshot = () => ({ workspaceId: 7, on: mockPush.on, tokenless: false, loading: mockPush.loading, failed: false })
    return {
        pushAvailable: true,
        pushPermission: async () => mockPush.permission,
        pushSyncSnapshot: snapshot,
        settledPushSync: async () => (mockPush.loading ? { ...snapshot(), on: mockPush.settled, loading: false } : snapshot()),
    }
})
const pushAnswering = (settled: boolean) => Object.assign(mockPush, { on: null, loading: true, settled })

describe('activityStepOf', () => {
    it('starts only with the app in the foreground, when someone works or waits', () => {
        expect(activityStepOf(crew('working'), false, true, true)).toBe('start')
        expect(activityStepOf(crew('waiting'), false, false, true)).toBe('none')
    })

    // RER-1609: nothing would ever tell it the crew is done, and its clock would count until the app is opened.
    it('starts nothing on a phone the hub cannot wake', () => {
        expect(activityStepOf(crew('working'), false, true, false)).toBe('none')
    })

    it('updates a running activity, from the background too', () => {
        expect(activityStepOf(crew('waiting', 'working'), true, false, true)).toBe('update')
        expect(activityStepOf(crew('waiting', 'working'), true, false, false)).toBe('update')
    })

    it('ends once nobody works nor waits, a coworker stopped on an error or done included', () => {
        expect(activityStepOf(crew(), true, false, true)).toBe('end')
        expect(activityStepOf(crew('error'), true, true, true)).toBe('end')
        expect(activityStepOf(crew('error', 'done'), true, true, true)).toBe('end')
        expect(activityStepOf(crew('error'), false, true, true)).toBe('none')
    })
})

describe('starting the Live Activity on iOS', () => {
    const { Platform, AppState } = jest.requireActual('react-native') as typeof import('react-native')
    const onIos = Platform.OS === 'ios' ? it : it.skip
    const start = () => (jest.requireMock('./CrewActivity') as { default: { start: jest.Mock } }).default.start

    beforeEach(() => {
        mockInstances.length = 0
        start().mockClear()
        mockInstance.update.mockClear()
        Object.assign(mockPush, { permission: 'granted', on: true, loading: false, settled: null })
        Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
    })
    afterEach(() => {
        mockInstances.length = 0
        mockRoster = null
    })

    onIos('goes stale on its own when no news comes for a while, so its clock stops', async () => {
        const before = Date.now()
        await syncCrewActivity(crew('working'))
        await syncCrewActivity(crew('waiting'))
        const startedStale = start().mock.calls[0]?.[2] as Date
        const updatedStale = (mockInstance.update.mock.calls[0] as unknown as [CrewWidgetProps, Date])[1]
        for (const stale of [startedStale, updatedStale]) {
            expect(stale.getTime() - before).toBeGreaterThanOrEqual(19 * 60_000)
            expect(stale.getTime() - before).toBeLessThanOrEqual(21 * 60_000)
        }
    })

    onIos('starts nothing where push is not allowed, nor turned off for this workspace', async () => {
        mockPush.permission = 'denied'
        await syncCrewActivity(crew('working'))
        mockPush.permission = 'granted'
        mockPush.on = false
        await syncCrewActivity(crew('working'))
        expect(start()).not.toHaveBeenCalled()
    })

    // Review of RER-1609: at a cold launch the crew is read before the hub says whether this phone rings.
    onIos('waits for the hub to say whether this phone rings before it starts', async () => {
        pushAnswering(false)
        await syncCrewActivity(crew('working'))
        expect(start()).not.toHaveBeenCalled()
        pushAnswering(true)
        await syncCrewActivity(crew('working'))
        expect(start()).toHaveBeenCalledTimes(1)
    })

    onIos('starts where the phone has no token to tell, as a simulator', async () => {
        mockPush.on = null
        await syncCrewActivity(crew('working'))
        expect(start()).toHaveBeenCalledTimes(1)
    })
})

describe('the Live Activity on iOS', () => {
    const { Platform } = jest.requireActual('react-native') as typeof import('react-native')
    const onIos = Platform.OS === 'ios' ? it : it.skip

    onIos('closes on the crew it showed, rather than an empty banner', async () => {
        const { AppState } = jest.requireActual('react-native') as typeof import('react-native')
        Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
        await syncCrewActivity({ ...EMPTY_CREW_WIDGET, members: [member('working', 'scout'), member('working', 'closer'), member('working', 'writer')] })
        await syncCrewActivity({ ...EMPTY_CREW_WIDGET, members: [member('waiting', 'closer'), member('working', 'writer')] })
        await syncCrewActivity({ ...EMPTY_CREW_WIDGET, members: [{ ...member('error', 'writer'), badge: 'Stopped' }] })
        const [, finale] = mockInstance.end.mock.calls[0] as unknown as [string, CrewWidgetProps]
        expect(mockInstance.end).toHaveBeenCalledWith('default', expect.anything())
        expect(finale.headline).toBe('2 done · 1 stopped')
        expect(finale.members.map(entry => [entry.id, entry.state])).toEqual([
            ['writer', 'error'],
            ['closer', 'done'],
            ['scout', 'done'],
        ])
        expect(mockRoster).toBeNull()
    })
})

const mockLiveUpdate = { show: jest.fn(async () => {}), isShowing: jest.fn(async () => false), end: jest.fn(async () => {}) }
// Read when the code runs: the factory itself runs before this file's constants exist.
jest.mock('./live-update', () => ({
    get LiveUpdate() {
        return mockLiveUpdate
    },
}))

describe('the Live Update on Android', () => {
    const { Platform } = jest.requireActual('react-native') as typeof import('react-native')
    const onAndroid = Platform.OS === 'android' ? it : it.skip

    onAndroid('keeps whoever waits on top, with the chip, and opens its conversation', async () => {
        mockLiveUpdate.isShowing.mockResolvedValueOnce(true)
        const props = { ...crew('waiting', 'working'), asksLine: 'Closer asks', needsYouLabel: 'Needs you', othersLine: '+1 at work' }
        props.members[0] = { ...props.members[0], line: 'Approve 12 emails', url: 'rerun://chat/conv-1?to=closer' }
        await syncCrewActivity(props)
        expect(mockLiveUpdate.show).toHaveBeenCalledWith({ title: 'Closer asks', text: 'Approve 12 emails · +1 at work', chip: 'Needs you', url: 'rerun://chat/conv-1?to=closer' }, 'Crew at work')
    })

    onAndroid('shows nothing on a phone the hub cannot wake', async () => {
        const { AppState } = jest.requireActual('react-native') as typeof import('react-native')
        Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
        mockLiveUpdate.show.mockClear()
        mockPush.on = false
        await syncCrewActivity(crew('working'))
        pushAnswering(false)
        await syncCrewActivity(crew('working'))
        Object.assign(mockPush, { on: true, loading: false, settled: null })
        expect(mockLiveUpdate.show).not.toHaveBeenCalled()
    })

    onAndroid('takes it down once nobody works nor waits', async () => {
        mockLiveUpdate.isShowing.mockResolvedValueOnce(true)
        await syncCrewActivity(crew())
        expect(mockLiveUpdate.end).toHaveBeenCalled()
    })

    onAndroid('takes it down on sign-out without asking whether it shows', async () => {
        mockLiveUpdate.end.mockClear()
        mockLiveUpdate.isShowing.mockClear()
        await endCrewActivity()
        expect(mockLiveUpdate.end).toHaveBeenCalledTimes(1)
        expect(mockLiveUpdate.isShowing).not.toHaveBeenCalled()
    })
})
