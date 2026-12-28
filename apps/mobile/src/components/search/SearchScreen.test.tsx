import type { BoardAgent } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'

import { InTab } from '@/components/layout/InTab'
import { SearchScreen } from '@/components/search/SearchScreen'
import { forgetHub, loadHub } from '@/data/hub-store'
import { boardKey } from '@/data/useBoard'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { ...jest.requireActual('@/components/ui/GlassButton'), GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})
// Jest's window is as wide as an iPad's: a phone unless a test says otherwise.
let mockSplit = false
jest.mock('@/components/layout/PaneSize', () => ({ ...jest.requireActual('@/components/layout/PaneSize'), useIsSplit: () => mockSplit }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: { workspace: { id: 1 } }, session: { access_token: 'token' } }) }))
jest.mock('@/api/board', () => ({ fetchBoard: () => new Promise(() => {}) }))
jest.mock('@/api/search', () => ({ searchConversations: async () => [] }))
jest.mock('@/data/local-cache', () => ({ cachedBoard: () => ({ read: () => null, save: () => {} }) }))
jest.mock('@/auth/supabase', () => ({ supabase: require('@/test/realtime').fakeSupabase }))
jest.mock('@/data/InboxProvider', () => ({ useUnseenDone: () => new Map() }))
jest.mock('@/data/useForemanName', () => ({ useForemanName: () => null, useChiefOfStaff: () => false, foremanNameValues: (name: string | null) => ({ named: name ? 'yes' : 'no', name: name ?? '' }) }))

describe('the search', () => {
    beforeEach(() => {
        jest.mocked(router.back).mockClear()
        mockSplit = false
        forgetHub()
    })

    it('goes back to the Home it was pushed over', async () => {
        await render(<SearchScreen />)
        await fireEvent.press(screen.getByLabelText('Back'))
        expect(router.back).toHaveBeenCalled()
        expect(screen.getByPlaceholderText('Search coworkers and conversations')).toBeTruthy()
    })

    it('has no way back as the tab bar’s own search', async () => {
        await render(
            <InTab>
                <SearchScreen />
            </InTab>
        )
        expect(screen.queryByLabelText('Back')).toBeNull()
        expect(screen.getByPlaceholderText('Search coworkers and conversations')).toBeTruthy()
    })

    it('goes back again once the window widens past the tab bar', async () => {
        mockSplit = true
        await render(
            <InTab>
                <SearchScreen />
            </InTab>
        )
        expect(screen.getByLabelText('Back')).toBeTruthy()
    })

    it('finds a coworker the Home read after the tab opened', async () => {
        const agent: BoardAgent = { id: 'ada', name: 'Ada', handle: 'ada', description: null, templateId: null, status: 'idle', workspaceId: 1, spaceId: 'box', disabledAt: null, disabledReason: null, look: null }
        await render(
            <InTab>
                <SearchScreen />
            </InTab>
        )
        await fireEvent.changeText(screen.getByPlaceholderText('Search coworkers and conversations'), 'Ada')
        expect(screen.queryByText('Ada')).toBeNull()

        await act(() => loadHub(boardKey(1), async () => ({ agents: [agent], overview: [], boxes: [] })))

        expect(screen.getByText('Ada')).toBeTruthy()
    })
})
