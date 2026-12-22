import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactElement, ReactNode } from 'react'

import HomeTabs from '@/app/(tabs)/_layout'
import BrainTabRoute from '@/app/(tabs)/brain-tab'
import VaultTabRoute from '@/app/(tabs)/vault-tab'

// expo-router's navigators do not load under Jest: the headless tabs hand each trigger whether its tab is
// open, here the first one, as the router does.
const mockOpened = jest.fn()
const mockMounted = jest.fn()
jest.mock('expo-router/ui', () => {
    const Pass = ({ children }: { children?: ReactNode }) => children ?? null
    const { cloneElement } = jest.requireActual('react')
    const TabTrigger = ({ name, children }: { name: string; children: ReactElement<Record<string, unknown>> }) => cloneElement(children, { isFocused: name === 'index', onPress: () => mockOpened(name) })
    // What the open tab's screen reads: whether it is a tab, and where its bottom edge is.
    const TabSlot = () => {
        const { Text } = jest.requireActual('react-native')
        const { useEffect } = jest.requireActual('react')
        const { useInTab } = jest.requireActual('@/components/layout/InTab')
        const { useSafeAreaInsets } = jest.requireMock('react-native-safe-area-context')
        useEffect(() => void mockMounted('tabs'), [])
        return <Text testID="probe">{`${useInTab() ? 'in a tab' : 'on its own'}, bottom ${useSafeAreaInsets().bottom}`}</Text>
    }
    return { Tabs: Pass, TabList: Pass, TabSlot, TabTrigger }
})
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)

let mockSplit = false
jest.mock('@/components/layout/PaneSize', () => ({ ...jest.requireActual('@/components/layout/PaneSize'), useIsSplit: () => mockSplit }))
let mockFeatures: Record<string, boolean> | undefined
let mockWorkspaceId = 1
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: { workspace: { id: mockWorkspaceId, features: mockFeatures } } }) }))

// Each screen of a tab says it is up, once per mount; a redirect says where it goes.
jest.mock('expo-router', () => ({
    Redirect: ({ href }: { href: string }) => {
        const { Text } = jest.requireActual('react-native')
        return <Text>{`redirect to ${href}`}</Text>
    },
}))
function mockScreen(name: string) {
    return function MockScreen() {
        const { Text } = jest.requireActual('react-native')
        const { useEffect } = jest.requireActual('react')
        useEffect(() => void mockMounted(name), [])
        return <Text>{name}</Text>
    }
}
jest.mock('@/components/brain/BrainScreen', () => ({ BrainScreen: mockScreen('brain') }))
jest.mock('@/components/connectors/VaultScreen', () => ({ VaultScreen: mockScreen('vault') }))

describe('the tabs of the Home', () => {
    beforeEach(() => {
        mockSplit = false
        mockFeatures = undefined
        mockWorkspaceId = 1
        mockOpened.mockClear()
        mockMounted.mockClear()
    })

    it('offers the coworkers, the Brain, the Vault and the settings, the open one selected', async () => {
        await render(<HomeTabs />)
        const tabs = screen.getAllByRole('tab')
        expect(tabs.map(tab => tab.props.accessibilityLabel)).toEqual(['Coworkers', 'Brain', 'Vault and connectors', 'Settings'])
        expect(screen.getByRole('tab', { name: 'Coworkers' }).props.accessibilityState).toEqual({ selected: true })
        expect(screen.getByRole('tab', { name: 'Brain' }).props.accessibilityState).toEqual({ selected: false })
        await fireEvent.press(screen.getByRole('tab', { name: 'Settings' }))
        expect(mockOpened).toHaveBeenCalledWith('settings-tab')
    })

    it('leaves out what the organization switched off', async () => {
        mockFeatures = { brain: false, vault: false }
        await render(<HomeTabs />)
        expect(screen.getAllByRole('tab').map(tab => tab.props.accessibilityLabel)).toEqual(['Coworkers', 'Settings'])
    })

    it('tells its screens they are a tab, with the bar as their bottom edge', async () => {
        await render(<HomeTabs />)
        expect(screen.getByTestId('probe').props.children).toBe('in a tab, bottom 52')
    })

    it('draws no bar on a wide window, whose rail reaches the same places', async () => {
        mockSplit = true
        await render(<HomeTabs />)
        expect(screen.queryAllByRole('tab')).toEqual([])
        expect(screen.getByTestId('probe').props.children).toBe('on its own, bottom 0')
    })

    it('keeps its screens mounted when the window crosses into a wide one', async () => {
        await render(<HomeTabs />)
        mockSplit = true
        await screen.rerender(<HomeTabs />)
        expect(screen.getByTestId('probe').props.children).toBe('on its own, bottom 0')
        expect(mockMounted).toHaveBeenCalledTimes(1)
    })
})

describe.each([
    ['brain', BrainTabRoute],
    ['vault', VaultTabRoute],
] as const)('the %s tab', (feature, Route) => {
    beforeEach(() => {
        mockFeatures = undefined
        mockWorkspaceId = 1
        mockMounted.mockClear()
    })

    it('starts over in another workspace, without the search or the state of the one before', async () => {
        await render(<Route />)
        await screen.rerender(<Route />)
        expect(mockMounted).toHaveBeenCalledTimes(1)
        mockWorkspaceId = 2
        await screen.rerender(<Route />)
        expect(mockMounted).toHaveBeenCalledTimes(2)
    })

    it('goes back to the coworkers where the workspace switched it off', async () => {
        mockFeatures = { [feature]: false }
        await render(<Route />)
        expect(screen.getByText('redirect to /')).toBeTruthy()
        expect(screen.queryByText(feature)).toBeNull()
    })
})

