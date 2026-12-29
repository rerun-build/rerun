import { fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'
import type { ReactNode } from 'react'

import { InTab } from '@/components/layout/InTab'
import { PreferencesSheet } from '@/components/settings/PreferencesSheet'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { ...jest.requireActual('@/components/ui/GlassButton'), GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})
jest.mock('@/components/ui/NativeMenu', () => {
    const Pass = ({ children }: { children?: ReactNode }) => children ?? null
    return { NativeMenu: Pass, ValueMenu: () => null, MenuItem: () => null, MenuToggle: () => null, MenuSection: Pass, SubMenu: Pass, CircleTrigger: () => null }
})
// Jest's window is as wide as an iPad's: a phone unless a test says otherwise.
let mockSplit = false
jest.mock('@/components/layout/PaneSize', () => ({ ...jest.requireActual('@/components/layout/PaneSize'), useIsSplit: () => mockSplit }))
let mockReferral: { link: string } | null = null
jest.mock('@/data/useReferral', () => ({ useReferral: () => ({ value: mockReferral }) }))
jest.mock('@/data/useBrand', () => ({ useLegalUrl: () => null }))
let mockCoworkerDomain: { sharedDomain: string; domain: { domain: string; status: 'pending' | 'verified' | 'error'; problem: null } | null; coworkers: [] } | null = null
jest.mock('@/components/settings/email/useCoworkerDomain', () => ({ useCoworkerDomain: () => mockCoworkerDomain }))
jest.mock('@/data/useMentionComputers', () => ({ useMentionComputers: () => null, useCanLinkComputers: () => false }))
jest.mock('@/store/useStoreBilling', () => ({ useStoreBilling: () => ({ billing: null, failed: false, reload: async () => null }), sellsHere: () => false }))
jest.mock('@/notifications/usePushPermission', () => ({ usePushPermission: () => ({ status: 'granted', on: true }) }))
jest.mock('@/call/call-prefs', () => ({ useCallPrefs: () => ({ voices: {} }) }))
jest.mock('@/components/festive/holiday-theme', () => ({ useHolidaySeason: () => false, useHolidayThemeChoice: () => [false, () => {}] }))
const mockSignOut = jest.fn(async () => {})
jest.mock('@/auth/AuthProvider', () => ({
    useAuth: () => ({
        me: { user: { name: 'Ada', email: 'ada@example.com' }, workspace: { id: 1, name: 'Acme', iconUrl: null, plan: 'pro', subscribed: true } },
        session: { access_token: 'token' },
        signOut: mockSignOut,
    }),
}))

describe('the preferences', () => {
    beforeEach(() => {
        jest.mocked(router.push).mockClear()
        jest.mocked(router.back).mockClear()
        mockSignOut.mockClear()
        mockReferral = null
        mockSplit = false
        mockCoworkerDomain = null
    })

    it('shows the domain of the coworkers’ addresses where the caller may read it', async () => {
        await render(<PreferencesSheet />)
        expect(screen.queryByTestId('row-email')).toBeNull()
        mockCoworkerDomain = { sharedDomain: 'rerun.email', domain: { domain: 'agents.acme.com', status: 'verified', problem: null }, coworkers: [] }
        await render(<PreferencesSheet />)
        expect(screen.getByText('agents.acme.com')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('row-email'))
        expect(router.push).toHaveBeenCalledWith('/settings/email')
    })

    it('invites friends only where the workspace can refer', async () => {
        await render(<PreferencesSheet />)
        expect(screen.queryByText('Invite friends')).toBeNull()
        mockReferral = { link: 'https://app.rerun.build/i/ada' }
        await render(<PreferencesSheet />)
        await fireEvent.press(screen.getByText('Invite friends'))
        expect(router.push).toHaveBeenCalledWith('/referral')
    })

    it('closes as a sheet, and has nothing to close as a tab of the Home', async () => {
        await render(<PreferencesSheet />)
        expect(screen.getByLabelText('Close')).toBeTruthy()
        await render(
            <InTab>
                <PreferencesSheet />
            </InTab>
        )
        expect(screen.queryByLabelText('Close')).toBeNull()
    })

    it('closes again once the window widens past the tab bar', async () => {
        mockSplit = true
        await render(
            <InTab>
                <PreferencesSheet />
            </InTab>
        )
        expect(screen.getByLabelText('Close')).toBeTruthy()
    })

    it('signs out from the tab without going back first', async () => {
        await render(
            <InTab>
                <PreferencesSheet />
            </InTab>
        )
        await fireEvent.press(screen.getByText('Sign out'))
        expect(mockSignOut).toHaveBeenCalled()
        expect(router.back).not.toHaveBeenCalled()
    })
})
