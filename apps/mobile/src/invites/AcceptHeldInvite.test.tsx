import { act, render, renderHook } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { ApiError } from '@/api/client'

import { AcceptHeldInvite } from './AcceptHeldInvite'
import { holdInvite, usePendingInvite } from './invite-link'

const TOKEN = '3f6c2a1e-8b4d-4c0e-9a7f-1d2e3f4a5b6c'
const mockAcceptInvitation = jest.fn()
const mockSwitchWorkspace = jest.fn()
const mockBackToHome = jest.fn()

jest.mock('@/api/account', () => ({ acceptInvitation: (...args: unknown[]) => mockAcceptInvitation(...args) }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 'jwt' }, switchWorkspace: mockSwitchWorkspace }) }))
jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://app.rerun.build' } }))
jest.mock('@/notifications/PushRouting', () => ({ backToHome: (...args: unknown[]) => mockBackToHome(...args) }))
jest.mock('expo-router', () => ({ useNavigationContainerRef: () => ({ isReady: () => true }) }))
jest.mock('use-intl', () => ({ useTranslations: () => (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key) }))

async function stillHeld() {
    const { result, unmount } = await renderHook(() => usePendingInvite())
    const held = result.current
    unmount()
    return held
}

async function openLink(link = `rerun://invite/${TOKEN}`) {
    await render(<AcceptHeldInvite />)
    await act(async () => {
        holdInvite(link)
    })
    await act(async () => {})
}

beforeEach(() => {
    mockAcceptInvitation.mockReset()
    mockBackToHome.mockReset()
    mockSwitchWorkspace.mockReset().mockResolvedValue(undefined)
    jest.spyOn(Alert, 'alert').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

describe('AcceptHeldInvite', () => {
    it('accepts the invitation once, then moves the phone to the workspace it joined, on its Home', async () => {
        mockAcceptInvitation.mockResolvedValue({ workspaceId: 42 })
        await openLink(`rerun://invite/${TOKEN}?server=${encodeURIComponent('https://app.rerun.build')}`)

        expect(mockAcceptInvitation).toHaveBeenCalledTimes(1)
        expect(mockAcceptInvitation).toHaveBeenCalledWith({ accessToken: 'jwt' }, TOKEN)
        expect(mockSwitchWorkspace).toHaveBeenCalledWith(42)
        expect(mockBackToHome).toHaveBeenCalledTimes(1)
        expect(mockSwitchWorkspace.mock.invocationCallOrder[0]).toBeLessThan(mockBackToHome.mock.invocationCallOrder[0])
        expect(Alert.alert).not.toHaveBeenCalled()
        expect(await stillHeld()).toBeNull()
    })

    it('says why the hub refused it, and stays where it is', async () => {
        mockAcceptInvitation.mockRejectedValue(new ApiError(410, 'This invitation has expired.', null, 'invitationExpired'))
        await openLink()

        expect(Alert.alert).toHaveBeenCalledWith('joinFailed', 'This invitation has expired.')
        expect(mockSwitchWorkspace).not.toHaveBeenCalled()
        expect(mockBackToHome).not.toHaveBeenCalled()
        expect(await stillHeld()).toBeNull()
    })

    it('stays where it is when the move to the joined workspace fails', async () => {
        mockAcceptInvitation.mockResolvedValue({ workspaceId: 42 })
        mockSwitchWorkspace.mockRejectedValue(new Error('offline'))
        jest.spyOn(console, 'warn').mockImplementation(() => {})
        await openLink()

        expect(mockBackToHome).not.toHaveBeenCalled()
        expect(Alert.alert).not.toHaveBeenCalled()
        expect(await stillHeld()).toBeNull()
    })

    it('does not ask its own hub for an invitation of another server, and names that server', async () => {
        await openLink(`rerun://invite/${TOKEN}?server=${encodeURIComponent('https://acme.rerun.build')}`)

        expect(mockAcceptInvitation).not.toHaveBeenCalled()
        expect(Alert.alert).toHaveBeenCalledWith('joinFailed', 'otherServer {"host":"acme.rerun.build"}')
        expect(await stillHeld()).toBeNull()
    })
})
