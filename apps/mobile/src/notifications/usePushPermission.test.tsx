import { act, render } from '@testing-library/react-native'
import { Text } from 'react-native'

import { registerDevice, unregisterDevice } from './push'
import { usePushPermission } from './usePushPermission'

const mockApi = jest.fn(async (...args: unknown[]): Promise<unknown> => (args[0] === '/api/v1/me/devices/push' ? { on: false } : undefined))
jest.mock('@/api/client', () => ({ hub: jest.requireActual('@/api/client').createHubClient((...args: unknown[]) => mockApi(...args)), appBuild: 7 }))
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0' }))
jest.mock('expo-constants', () => ({ expoConfig: { extra: { eas: { projectId: 'project-1' } }, android: { googleServicesFile: './google-services.json' } } }))
jest.mock('expo-device', () => ({ isDevice: true }))
jest.mock('expo-secure-store', () => ({ getItem: () => null, getItemAsync: async () => null, setItemAsync: async () => undefined }))
const mockPermissions = { status: 'granted' }
const pushToken = async () => ({ data: 'ExponentPushToken[abc]' })
const mockPushToken = jest.fn(pushToken)
jest.mock('expo-notifications', () => ({
    AndroidImportance: { LOW: 4, DEFAULT: 5, HIGH: 6 },
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: async () => null,
    getPermissionsAsync: async () => mockPermissions,
    requestPermissionsAsync: async () => mockPermissions,
    getExpoPushTokenAsync: () => mockPushToken(),
    setNotificationCategoryAsync: async () => null,
}))
const WORKSPACE_ID = 27554
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 'jwt' }, me: { user: { id: 'user-1' }, workspace: { id: 27554 } } }) }))

const caller = { accessToken: 'jwt', workspaceId: WORKSPACE_ID }
const syncs = () => mockApi.mock.calls.filter(([path]) => path === '/api/v1/me/devices/push').length
const settle = () => act(async () => await new Promise(resolve => setTimeout(resolve, 0)))

function PushState() {
    const { status, on, loading, failed } = usePushPermission()
    return <Text testID="push">{JSON.stringify({ status, on, loading, failed })}</Text>
}

async function openNotifications() {
    const view = await render(<PushState />)
    await settle()
    return JSON.parse(String(view.getByTestId('push').props.children))
}

beforeEach(async () => {
    await unregisterDevice(caller)
    mockApi.mockClear()
    mockPushToken.mockReset().mockImplementation(pushToken)
})

describe('usePushPermission', () => {
    // RER-1286: allowed in the phone's settings after the launch registered nothing, the switch stayed
    // out of the Notifications screen until the app was started again.
    it('registers the phone once it is allowed after a launch that had no token to give', async () => {
        mockPermissions.status = 'denied'
        await registerDevice(caller)
        expect(syncs()).toBe(0)

        mockPermissions.status = 'granted'
        expect(await openNotifications()).toEqual({ status: 'granted', on: false, loading: false, failed: false })
        expect(syncs()).toBe(1)
    })

    it('asks the hub nothing more when the launch already registered the phone', async () => {
        mockPermissions.status = 'granted'
        await registerDevice(caller)
        expect(syncs()).toBe(1)

        expect(await openNotifications()).toEqual({ status: 'granted', on: false, loading: false, failed: false })
        expect(syncs()).toBe(1)
    })

    it('asks nothing again on a phone allowed but with no token to give, so no skeleton flashes', async () => {
        mockPermissions.status = 'granted'
        mockPushToken.mockRejectedValue(new Error('Default FirebaseApp is not initialized in this process'))
        await registerDevice(caller)

        const closed = { status: 'granted', on: null, loading: false, failed: false }
        expect(await openNotifications()).toEqual(closed)
        expect(await openNotifications()).toEqual(closed)
        expect(mockPushToken).toHaveBeenCalledTimes(1)
        expect(syncs()).toBe(0)
    })

    it('waits for the launch still on its way instead of asking the hub a second time', async () => {
        mockPermissions.status = 'granted'
        let answer: (value: unknown) => void = () => {}
        mockApi.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)))
        const launch = registerDevice(caller)
        await settle()
        expect(syncs()).toBe(1)

        const view = await render(<PushState />)
        await settle()
        expect(syncs()).toBe(1)

        await act(async () => {
            answer({ on: false })
            await launch
        })
        expect(JSON.parse(String(view.getByTestId('push').props.children))).toEqual({ status: 'granted', on: false, loading: false, failed: false })
        expect(syncs()).toBe(1)
    })
})
