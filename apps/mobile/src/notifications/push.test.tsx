import { act, render } from '@testing-library/react-native'
import { ANDROID_PUSH_CHANNELS, FOREMAN_AGENT_ID } from '@rerun/contracts'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'

import appJson from '../../app.json'
import { brand } from '@/theme/tokens'

import { askForPushOnce, pushAvailable, pushSyncSnapshot, registerDevice, setConversationOnScreen, settledPushSync, turnOffPush, turnOnPush, unregisterDevice } from './push'
import { OpenPushTarget, usePushTarget, useShortcutTarget } from './PushRouting'
import { holdShortcut } from './shortcut-link'

// The hub answers whether the phone rings for the workspace (RER-840), and nothing to a sign-out.
const mockApi = jest.fn(async (...args: unknown[]): Promise<unknown> => (args[0] === '/api/v1/me/devices/push' ? { on: true } : undefined))
jest.mock('@/api/client', () => ({ hub: jest.requireActual('@/api/client').createHubClient((...args: unknown[]) => mockApi(...args)), appBuild: 7 }))
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0' }))
const RERUN_CLOUD_CONFIG = { extra: { eas: { projectId: 'project-1' } }, android: { googleServicesFile: './google-services.json' } }
// Read through a global: push.ts reads the config while the test file is still importing it.
const testGlobal = globalThis as { mockExpoConfig?: object }
jest.mock('expo-constants', () => ({
    get expoConfig() {
        return (globalThis as { mockExpoConfig?: object }).mockExpoConfig ?? { extra: { eas: { projectId: 'project-1' } }, android: { googleServicesFile: './google-services.json' } }
    },
}))
const mockDevice = { isDevice: true }
jest.mock('expo-device', () => ({ get isDevice() { return mockDevice.isDevice } }))
const mockStore = new Map<string, string>()
jest.mock('expo-secure-store', () => ({ getItem: () => null, getItemAsync: async (key: string) => mockStore.get(key) ?? null, setItemAsync: async (key: string, value: string) => void mockStore.set(key, value) }))

const mockPermissions = { status: 'granted' }
const mockCalls: string[] = []
const mockRequestPermissions = jest.fn(async () => {
    mockCalls.push('requestPermissions')
    return mockPermissions
})
const mockSetChannel = jest.fn(async (id: string, _channel: unknown) => {
    mockCalls.push(`channel:${id}`)
    return null
})
const mockSetCategory = jest.fn(async (..._args: unknown[]) => null)
const mockPushToken = jest.fn(async () => ({ data: 'ExponentPushToken[abc]' }))
let mockLastResponse: unknown = null
jest.mock('expo-notifications', () => ({
    AndroidImportance: { LOW: 4, DEFAULT: 5, HIGH: 6 },
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: (id: string, channel: unknown) => mockSetChannel(id, channel),
    getPermissionsAsync: async () => mockPermissions,
    requestPermissionsAsync: () => mockRequestPermissions(),
    getExpoPushTokenAsync: () => mockPushToken(),
    setBadgeCountAsync: jest.fn(),
    useLastNotificationResponse: () => mockLastResponse,
    setNotificationCategoryAsync: (...args: unknown[]) => mockSetCategory(...args),
}))
const mockPush = jest.fn((..._args: unknown[]) => void mockCalls.push('navigate'))
// The navigation state as the router holds it: its root slot, then the app's Stack (`app`), the Home alone by default.
type MockRoute = { name: string; state?: { key: string; index: number; routes: MockRoute[] } }
function appStackOf(routes: MockRoute[]) {
    return { key: 'root', index: 0, routes: [{ name: '__root', state: { key: 'app', index: routes.length - 1, routes } }] }
}
const mockRoot = { state: appStackOf([{ name: '(tabs)' }]) }
const mockDispatch = jest.fn((..._args: unknown[]) => void mockCalls.push('dismiss'))
jest.mock('expo-router', () => ({
    router: { push: (...args: unknown[]) => mockPush(...args) },
    useNavigationContainerRef: () => ({ getRootState: () => mockRoot.state, dispatch: (...args: unknown[]) => mockDispatch(...args) }),
}))
// The active workspace as the AuthProvider holds it. A test moves it itself, as the provider does once
// a switch has answered (its own tests cover that part), then renders again.
const mockAuth = { workspaceId: 18259 }
const mockSwitchWorkspace = jest.fn(async (workspaceId: number) => void mockCalls.push(`switch:${workspaceId}`))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: { workspace: { id: mockAuth.workspaceId } }, switchWorkspace: mockSwitchWorkspace }) }))

function Routing({ shellShown = true }: { shellShown?: boolean }) {
    const push = usePushTarget()
    const shortcut = useShortcutTarget()
    if (!shellShown) return null
    return (
        <>
            <OpenPushTarget href={push.href} onOpened={push.opened} />
            <OpenPushTarget href={shortcut.href} onOpened={shortcut.opened} />
        </>
    )
}

const settle = () => act(async () => await new Promise(resolve => setTimeout(resolve, 0)))

let view: Awaited<ReturnType<typeof render>> | null = null
async function renderRouting({ shellShown = true }: { shellShown?: boolean } = {}) {
    view = await render(<Routing shellShown={shellShown} />)
    await settle()
}

async function moveTo(workspaceId: number, { shellShown = true }: { shellShown?: boolean } = {}) {
    mockAuth.workspaceId = workspaceId
    await view!.rerender(<Routing shellShown={shellShown} />)
    await settle()
}

beforeEach(() => {
    mockCalls.length = 0
    mockPush.mockClear()
    mockDispatch.mockClear()
    mockRoot.state = appStackOf([{ name: '(tabs)' }])
    mockSwitchWorkspace.mockClear()
    mockAuth.workspaceId = 18259
})
afterEach(() => {
    jest.useRealTimers()
    view?.unmount()
    view = null
})

const caller = { accessToken: 'jwt', workspaceId: 7 }
const notification = (data: object, identifier = 'n1') => ({ request: { identifier, content: { data } } }) as unknown as Notifications.Notification

describe('push registration', () => {
    beforeEach(() => {
        mockApi.mockClear()
        mockRequestPermissions.mockClear()
        mockSetChannel.mockClear()
        mockPushToken.mockClear()
        mockCalls.length = 0
        mockStore.clear()
        mockDevice.isDevice = true
        mockPermissions.status = 'granted'
    })

    it('registers the token of an allowed phone, and nothing from a simulator', async () => {
        expect(await registerDevice(caller)).toBe(true)
        expect(mockApi).toHaveBeenCalledWith('/api/v1/me/devices/push', { ...caller, method: 'POST', body: { token: 'ExponentPushToken[abc]', platform: Platform.OS, appVersion: '1.0.0 (7)' } })
        mockApi.mockClear()
        mockDevice.isDevice = false
        expect(await registerDevice(caller)).toBeNull()
        expect(mockApi).not.toHaveBeenCalled()
    })

    // RER-840: turning push on or off speaks for the workspace of the caller only; a launch changes nothing.
    it('turns push on and off for the workspace it is asked in', async () => {
        mockPermissions.status = 'undetermined'
        mockRequestPermissions.mockImplementationOnce(async () => {
            mockPermissions.status = 'granted'
            return mockPermissions
        })
        expect(await turnOnPush(caller)).toBe('granted')
        expect(pushSyncSnapshot()).toMatchObject({ workspaceId: 7, on: true, loading: false, failed: false })
        expect(mockApi).toHaveBeenLastCalledWith('/api/v1/me/devices/push', expect.objectContaining({ workspaceId: 7, body: expect.objectContaining({ push: true }) }))
        mockApi.mockImplementationOnce(async () => ({ on: false }))
        expect(await turnOffPush(caller)).toBe(false)
        expect(pushSyncSnapshot().on).toBe(false)
        expect(mockApi).toHaveBeenLastCalledWith('/api/v1/me/devices/push', expect.objectContaining({ workspaceId: 7, body: expect.objectContaining({ push: false }) }))
    })

    // Review of RER-840: a refresh that left before a toggle must not put back what the toggle changed,
    // and the calls leave one after the other so the hub never reads a list another call is writing.
    it('sends one call at a time and keeps what a toggle said over a refresh answering meanwhile', async () => {
        await registerDevice(caller)
        const order: string[] = []
        let answerRefresh: (value: unknown) => void = () => {}
        mockApi.mockImplementationOnce(async () => {
            order.push('refresh')
            return new Promise(resolve => (answerRefresh = resolve))
        })
        mockApi.mockImplementationOnce(async () => {
            order.push('toggle')
            return { on: false }
        })
        const refresh = registerDevice(caller)
        const toggle = turnOffPush(caller)
        expect(pushSyncSnapshot().on).toBe(false)
        await settle()
        expect(order).toEqual(['refresh'])
        answerRefresh({ on: true })
        await Promise.all([refresh, toggle])
        expect(order).toEqual(['refresh', 'toggle'])
        expect(pushSyncSnapshot().on).toBe(false)
    })

    it('puts the switch back when a toggle fails, and says a refresh failed', async () => {
        await registerDevice(caller)
        expect(pushSyncSnapshot().on).toBe(true)
        mockApi.mockImplementationOnce(async () => {
            throw new Error('offline')
        })
        await expect(turnOffPush(caller)).rejects.toThrow('offline')
        expect(pushSyncSnapshot()).toMatchObject({ on: true, failed: false })
        mockApi.mockImplementationOnce(async () => {
            throw new Error('offline')
        })
        await expect(registerDevice({ ...caller, workspaceId: 8 })).rejects.toThrow('offline')
        expect(pushSyncSnapshot()).toMatchObject({ workspaceId: 8, on: null, loading: false, failed: true })
    })

    // Review of RER-1609: the Live Activity starts once the hub has said whether this phone rings.
    // The hub is always answered before any expectation: a call left waiting would hold the queue of every later test.
    it('hands the answer of the sync on its way, or what it knows once the wait runs out', async () => {
        let answer: (value: unknown) => void = () => {}
        const hubWaits = () => new Promise(resolve => (answer = resolve))
        const settledWithin = (ms: number) => (async () => settledPushSync(ms))().catch((error: unknown) => error)

        mockApi.mockImplementationOnce(hubWaits)
        const sync = registerDevice({ ...caller, workspaceId: 9 })
        await settle()
        const whileLoading = pushSyncSnapshot()
        const settled = settledWithin(5_000)
        answer({ on: false })
        await sync
        expect(whileLoading).toMatchObject({ workspaceId: 9, on: null, loading: true })
        expect(await settled).toMatchObject({ workspaceId: 9, on: false, loading: false })

        mockApi.mockImplementationOnce(hubWaits)
        const slow = registerDevice({ ...caller, workspaceId: 10 })
        await settle()
        const timedOut = await settledWithin(10)
        answer({ on: true })
        await slow
        expect(timedOut).toMatchObject({ workspaceId: 10, on: null, loading: true })
    })

    it('turns push on for the workspace of the first message once it is allowed', async () => {
        await askForPushOnce(caller)
        expect(mockApi).toHaveBeenCalledWith('/api/v1/me/devices/push', expect.objectContaining({ workspaceId: 7, body: expect.objectContaining({ push: true }) }))
    })

    it('asks for permission once, ever', async () => {
        await askForPushOnce(caller)
        await askForPushOnce(caller)
        expect(mockRequestPermissions).toHaveBeenCalledTimes(1)
    })

    it('registers at launch where the permission comes with the install (Android before 13), without asking', async () => {
        await registerDevice(caller)
        expect(mockRequestPermissions).not.toHaveBeenCalled()
        expect(mockApi).toHaveBeenCalledWith('/api/v1/me/devices/push', expect.objectContaining({ method: 'POST', body: expect.not.objectContaining({ push: expect.anything() }) }))
    })

    it('creates the Android channels before it asks (Android 13 shows no prompt without one), and none on iOS', async () => {
        mockPermissions.status = 'undetermined'
        mockRequestPermissions.mockImplementationOnce(async () => {
            mockCalls.push('requestPermissions')
            mockPermissions.status = 'granted'
            return mockPermissions
        })
        await askForPushOnce(caller)
        if (Platform.OS === 'android') {
            expect(mockCalls.indexOf('requestPermissions')).toBeGreaterThan(mockCalls.indexOf(`channel:${ANDROID_PUSH_CHANNELS.silent}`))
            expect(mockCalls.indexOf('requestPermissions')).toBeGreaterThan(mockCalls.indexOf(`channel:${ANDROID_PUSH_CHANNELS.messages}`))
            expect(mockSetChannel).toHaveBeenCalledWith(ANDROID_PUSH_CHANNELS.messages, expect.objectContaining({ name: 'Coworker messages', importance: AndroidImportance.HIGH, sound: 'default' }))
            expect(mockSetChannel).toHaveBeenCalledWith(ANDROID_PUSH_CHANNELS.silent, expect.objectContaining({ name: 'Finished tasks', importance: AndroidImportance.LOW, sound: null }))
        } else {
            expect(mockSetChannel).not.toHaveBeenCalled()
        }
        expect(mockApi).toHaveBeenCalledTimes(1)
    })

    it('registers nothing when the person says no', async () => {
        mockPermissions.status = 'denied'
        expect(await turnOnPush(caller)).toBe('denied')
        expect(mockPushToken).not.toHaveBeenCalled()
        expect(mockApi).not.toHaveBeenCalled()
    })

    it('stays quiet when the phone has no token to give, as an Android phone without Play Services', async () => {
        mockPushToken.mockRejectedValueOnce(new Error('Default FirebaseApp is not initialized in this process'))
        await expect(registerDevice(caller)).resolves.toBeNull()
        expect(mockApi).not.toHaveBeenCalled()
    })

    it('registers the buttons under a push, simulator included, worded in the current language', async () => {
        mockSetCategory.mockClear()
        mockDevice.isDevice = false
        await registerDevice(caller)
        const categories = Object.fromEntries(mockSetCategory.mock.calls.map(([id, actions]) => [id, (actions as { identifier: string; buttonTitle: string; options: { opensAppToForeground: boolean; isAuthenticationRequired: boolean } }[]).map(action => `${action.identifier}:${action.buttonTitle}`)]))
        expect(categories).toEqual({ 'rerun.approval': ['approve:Approve', 'deny:Deny', 'open:Open'], 'rerun.question': ['reply:Answer', 'open:Open'], 'rerun.reply': ['reply:Reply'] })
        const approve = (mockSetCategory.mock.calls.find(([id]) => id === 'rerun.approval')![1] as { options: object }[])[0]
        expect(approve.options).toMatchObject({ opensAppToForeground: Platform.OS === 'android', isAuthenticationRequired: true })
    })

    it('drops the token on sign-out', async () => {
        await registerDevice(caller)
        await unregisterDevice({ accessToken: 'jwt' })
        expect(mockApi).toHaveBeenLastCalledWith('/api/v1/me/devices', expect.objectContaining({ accessToken: 'jwt', method: 'DELETE', body: { token: 'ExponentPushToken[abc]', platform: Platform.OS } }))
    })

    // RER-675: a launch whose registration failed or never ran left the token to the account signing
    // out, and the phone's next account never got a push.
    it('drops the token on sign-out even when this launch never registered it', async () => {
        await unregisterDevice({ accessToken: 'jwt' })
        expect(mockApi).toHaveBeenCalledTimes(1)
        expect(mockApi).toHaveBeenCalledWith('/api/v1/me/devices', expect.objectContaining({ accessToken: 'jwt', method: 'DELETE', body: { token: 'ExponentPushToken[abc]', platform: Platform.OS } }))
    })

    it('asks nothing of the hub on sign-out from a phone that never allowed pushes', async () => {
        mockPermissions.status = 'denied'
        await unregisterDevice({ accessToken: 'jwt' })
        expect(mockApi).not.toHaveBeenCalled()
    })

    it('gives up on a token Expo never hands back, so the sign-out still ends', async () => {
        jest.useFakeTimers()
        mockPushToken.mockReturnValueOnce(new Promise(() => {}))
        const unregistering = unregisterDevice({ accessToken: 'jwt' })
        await jest.advanceTimersByTimeAsync(5_000)
        await expect(unregistering).resolves.toBeUndefined()
        expect(mockApi).not.toHaveBeenCalled()
    })
})

describe('push display and taps', () => {
    it('keeps quiet about the conversation on screen, and shows the others', async () => {
        const mockHandler = jest.mocked(Notifications.setNotificationHandler).mock.calls[0][0]
        setConversationOnScreen('conv-1')
        expect(await mockHandler!.handleNotification(notification({ agentId: 'a1', conversationId: 'conv-1', kind: 'question' }))).toMatchObject({ shouldShowBanner: false })
        expect(await mockHandler!.handleNotification(notification({ agentId: 'a1', conversationId: 'conv-2', kind: 'question' }))).toMatchObject({ shouldShowBanner: true })
        setConversationOnScreen(null)
    })

    it('opens the conversation a tapped push is about, once', async () => {
        mockLastResponse = { notification: notification({ agentId: 'a1', conversationId: 'conv-2', kind: 'question' }, 'n9') }
        await renderRouting()
        await view!.rerender(<Routing />)
        await settle()
        expect(mockPush).toHaveBeenCalledTimes(1)
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'conv-2', to: 'a1' } })
        expect(mockDispatch).not.toHaveBeenCalled()
    })

    it('opens the inbox of its workspace for a message of the team, and nothing for a notice', async () => {
        mockLastResponse = { notification: notification({ workspaceId: 18259, agentId: null, conversationId: null, kind: 'system' }, 'n-system') }
        await renderRouting()
        expect(mockPush).toHaveBeenCalledWith('/inbox')

        mockPush.mockClear()
        mockLastResponse = { notification: notification({ workspaceId: 18259, agentId: null, conversationId: null, kind: 'notice' }, 'n-notice') }
        await view!.rerender(<Routing />)
        await settle()
        expect(mockPush).not.toHaveBeenCalled()
    })

    // RER-1528: pushed above a sheet, the conversation opened inside it, its header pushed down by the sheet's top.
    async function tapWith(routes: MockRoute[]) {
        mockRoot.state = appStackOf(routes)
        mockLastResponse = { notification: notification({ agentId: 'a1', conversationId: 'conv-12', kind: 'question' }, 'n19') }
        await renderRouting()
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'conv-12', to: 'a1' } })
    }

    it('closes the sheet on screen before it opens the conversation', async () => {
        await tapWith([{ name: '(tabs)' }, { name: 'new-coworker' }])
        expect(mockCalls).toEqual(['dismiss', 'navigate'])
        expect(mockDispatch).toHaveBeenCalledWith({ type: 'POP', payload: { count: 1 }, target: 'app' })
    })

    it('closes a sheet from one of its own pages, not only that page', async () => {
        await tapWith([{ name: '(tabs)' }, { name: 'settings', state: { key: 'settings', index: 1, routes: [{ name: 'index' }, { name: 'notifications' }] } }])
        expect(mockCalls).toEqual(['dismiss', 'navigate'])
        expect(mockDispatch).toHaveBeenCalledWith({ type: 'POP', payload: { count: 1 }, target: 'app' })
    })

    it('closes the sheet over any tab of the Home, in the Stack that holds the tabs', async () => {
        await tapWith([{ name: '(tabs)', state: { key: 'tabs', index: 1, routes: [{ name: 'index' }, { name: 'brain-tab' }] } }, { name: 'inbox' }])
        expect(mockCalls).toEqual(['dismiss', 'navigate'])
        expect(mockDispatch).toHaveBeenCalledWith({ type: 'POP', payload: { count: 1 }, target: 'app' })
    })

    it('keeps a call going under the conversation', async () => {
        await tapWith([{ name: '(tabs)' }, { name: 'call/[id]' }, { name: 'model' }])
        expect(mockDispatch).toHaveBeenCalledWith({ type: 'POP', payload: { count: 1 }, target: 'app' })
    })

    it('closes nothing when the call is on top', async () => {
        await tapWith([{ name: '(tabs)' }, { name: 'call/[id]' }])
        expect(mockCalls).toEqual(['navigate'])
    })

    it('opens nothing for a button that answers in place', async () => {
        mockPush.mockClear()
        mockLastResponse = { actionIdentifier: 'approve', notification: notification({ agentId: 'a1', conversationId: 'conv-11', kind: 'approval' }, 'n18') }
        await renderRouting()
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('opens a push from the Foreman on its own chat page', async () => {
        mockLastResponse = { notification: notification({ agentId: FOREMAN_AGENT_ID, conversationId: 'conv-3', kind: 'question' }, 'n10') }
        await renderRouting()
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'conv-3' } })
    })
})

// RER-56: a push about a conversation of another workspace opened it under the phone's workspace, where
// the hub answers 404.
describe('a tapped push from another workspace', () => {
    it('switches to the workspace of the push, and opens its conversation only once that workspace is active', async () => {
        mockLastResponse = { notification: notification({ workspaceId: 1, agentId: 'a1', conversationId: 'conv-4', kind: 'question' }, 'n11') }
        await renderRouting()
        expect(mockCalls).toEqual(['switch:1'])
        await moveTo(1)
        expect(mockCalls).toEqual(['switch:1', 'navigate'])
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'conv-4', to: 'a1' } })
    })

    it('asks for the switch once, however often the screen renders while it is on its way', async () => {
        mockLastResponse = { notification: notification({ workspaceId: 1, agentId: 'a1', conversationId: 'conv-10', kind: 'question' }, 'n17') }
        await renderRouting()
        await view!.rerender(<Routing />)
        await view!.rerender(<Routing />)
        await settle()
        expect(mockSwitchWorkspace).toHaveBeenCalledTimes(1)
    })

    it('does not switch for a push of the workspace the phone is on', async () => {
        mockLastResponse = { notification: notification({ workspaceId: 18259, agentId: 'a1', conversationId: 'conv-5', kind: 'question' }, 'n12') }
        await renderRouting()
        expect(mockCalls).toEqual(['navigate'])
    })

    it('opens a push that names no workspace where the phone is, as before', async () => {
        mockLastResponse = { notification: notification({ agentId: 'a1', conversationId: 'conv-6', kind: 'question' }, 'n13') }
        await renderRouting()
        expect(mockCalls).toEqual(['navigate'])
    })

    it('stays where it is when the switch is refused, and gives the push up for good', async () => {
        mockSwitchWorkspace.mockRejectedValueOnce(new Error('HTTP 403'))
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        mockLastResponse = { notification: notification({ workspaceId: 1, agentId: 'a1', conversationId: 'conv-7', kind: 'question' }, 'n14') }
        await renderRouting()
        expect(mockPush).not.toHaveBeenCalled()
        await moveTo(1)
        expect(mockPush).not.toHaveBeenCalled()
        expect(mockSwitchWorkspace).toHaveBeenCalledTimes(1)
        warn.mockRestore()
    })

    it('waits for the conversation screens behind a workspace with no plan, then opens it', async () => {
        mockLastResponse = { notification: notification({ workspaceId: 1, agentId: 'a1', conversationId: 'conv-8', kind: 'question' }, 'n15') }
        await renderRouting({ shellShown: false })
        expect(mockCalls).toEqual(['switch:1'])
        await moveTo(1, { shellShown: false })
        expect(mockCalls).toEqual(['switch:1'])
        await moveTo(1)
        expect(mockCalls).toEqual(['switch:1', 'navigate'])
    })

    it('does not open the conversation under a workspace the phone has moved to before it could open', async () => {
        mockLastResponse = { notification: notification({ workspaceId: 1, agentId: 'a1', conversationId: 'conv-9', kind: 'question' }, 'n16') }
        await renderRouting({ shellShown: false })
        await moveTo(7)
        expect(mockPush).not.toHaveBeenCalled()
    })
})

describe('a tapped shortcut of a coworker', () => {
    const GENERAL = { pathname: '/chat/[id]', params: { id: 'general', to: 'a1' } }
    const tap = (workspaceId: number) => act(async () => void holdShortcut(`rerun://chat/general?to=a1&workspace=${workspaceId}`))

    beforeEach(() => {
        mockLastResponse = null
    })

    it('opens in the workspace the phone is on, without switching, each time it is tapped', async () => {
        await renderRouting()
        await tap(18259)
        await settle()
        await tap(18259)
        await settle()
        expect(mockCalls).toEqual(['navigate', 'navigate'])
        expect(mockPush).toHaveBeenLastCalledWith(GENERAL)
    })

    it('switches to its workspace first, whether it launched the app or found it open', async () => {
        await tap(1)
        await renderRouting()
        expect(mockCalls).toEqual(['switch:1'])
        await moveTo(1)
        expect(mockCalls).toEqual(['switch:1', 'navigate'])
        expect(mockPush).toHaveBeenCalledWith(GENERAL)
        await tap(7)
        await settle()
        expect(mockCalls).toEqual(['switch:1', 'navigate', 'switch:7'])
        await moveTo(7)
        expect(mockCalls).toEqual(['switch:1', 'navigate', 'switch:7', 'navigate'])
    })

    it('does not take the phone back once it has opened, when the person moves on', async () => {
        await renderRouting()
        await tap(1)
        await moveTo(1)
        await moveTo(7)
        expect(mockCalls).toEqual(['switch:1', 'navigate'])
    })

    it('stays where it is when the switch is refused, and gives the shortcut up for good', async () => {
        mockSwitchWorkspace.mockRejectedValueOnce(new Error('HTTP 403'))
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        await renderRouting()
        await tap(1)
        await settle()
        await moveTo(1)
        expect(mockPush).not.toHaveBeenCalled()
        warn.mockRestore()
    })

    it('holds back no push while it waits behind a workspace with no plan, nor opens under another one', async () => {
        await renderRouting({ shellShown: false })
        await tap(1)
        mockLastResponse = { notification: notification({ workspaceId: 18259, agentId: 'a2', conversationId: 'conv-12', kind: 'question' }, 'n19') }
        await moveTo(18259)
        expect(mockPush.mock.calls).toEqual([[{ pathname: '/chat/[id]', params: { id: 'conv-12', to: 'a2' } }]])
        await moveTo(1)
        expect(mockPush).toHaveBeenLastCalledWith(GENERAL)
        expect(mockPush).toHaveBeenCalledTimes(2)
    })
})

describe('push availability', () => {
    it('is offered where a token can be had', () => {
        expect(pushAvailable).toBe(true)
    })

    it('is not offered on an Android build made without Firebase, nor in a build without an EAS project', () => {
        const pushAvailableWith = (expoConfig: object) => {
            testGlobal.mockExpoConfig = expoConfig
            let available: boolean | undefined
            jest.isolateModules(() => {
                available = require('./push').pushAvailable
            })
            testGlobal.mockExpoConfig = undefined
            return available
        }
        expect(pushAvailableWith({ extra: RERUN_CLOUD_CONFIG.extra })).toBe(Platform.OS !== 'android')
        expect(pushAvailableWith({ android: RERUN_CLOUD_CONFIG.android })).toBe(false)
    })

    it('rings Android pushes on the default channel, with the brand color', () => {
        const plugin = appJson.expo.plugins.find(entry => Array.isArray(entry) && entry[0] === 'expo-notifications') as [string, { color: string; defaultChannel: string; icon: string }]
        expect(plugin[1]).toMatchObject({ color: brand.base, defaultChannel: ANDROID_PUSH_CHANNELS.messages, icon: './assets/images/notification-icon.png' })
    })
})
