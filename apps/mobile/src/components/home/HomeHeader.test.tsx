import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

import { HomeHeader } from '@/components/home/HomeHeader'
import { ProvideSide } from '@/components/layout/SideShell'

jest.mock('@/components/home/WorkspaceMenu', () => {
    const { Text } = jest.requireActual('react-native')
    return { WorkspaceMenu: () => <Text>workspace menu</Text> }
})
jest.mock('@/components/home/InboxButton', () => ({ InboxButton: () => null }))
jest.mock('@/components/ui/NativeMenu', () => {
    const Pass = ({ children }: { children?: ReactNode }) => children ?? null
    return { NativeMenu: () => null, MenuItem: Pass, CircleTrigger: () => null }
})
jest.mock('@/auth/AuthProvider', () => ({ useCan: () => true }))
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { ...jest.requireActual('@/components/ui/GlassButton'), GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})

const header = (sidebar?: boolean) => <HomeHeader sidebar={sidebar} inboxCount={0} onInbox={() => {}} onNewCoworker={() => {}} onFromTemplate={() => {}} onNewBox={() => {}} />
const side = { open: false, show: () => {}, hide: () => {}, docked: true }

describe('the header of the Home', () => {
    it('switches workspace at the top left of a phone, where the tabs reach everything else', async () => {
        await render(<ProvideSide control={side}>{header()}</ProvideSide>)
        expect(screen.getByText('workspace menu')).toBeTruthy()
        expect(screen.queryByLabelText('Menu')).toBeNull()
    })

    it('folds the rail from the list beside the conversation', async () => {
        await render(<ProvideSide control={side}>{header(true)}</ProvideSide>)
        expect(screen.getByLabelText('Menu')).toBeTruthy()
        expect(screen.queryByText('workspace menu')).toBeNull()
    })
})
