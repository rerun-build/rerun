import type { McpServerView } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

import { BOX_MANAGE_REASON } from '@/auth/access'

import { CoworkerApps } from './CoworkerApps'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))
jest.mock('expo-image', () => ({ Image: () => null }))
jest.mock('@/components/ui/NativeMenu', () => {
    const { Pressable, Text, View } = jest.requireActual('react-native')
    return {
        NativeMenu: ({ label, children }: { label?: string; children: ReactNode }) => <View accessibilityLabel={label}>{children}</View>,
        MenuItem: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) => (
            <Pressable accessibilityRole="menuitem" accessibilityLabel={label} disabled={disabled} onPress={onPress}>
                <Text>{label}</Text>
            </Pressable>
        ),
        CircleTrigger: () => null,
    }
})

const byDesign = (status: McpServerView['status']): McpServerView => ({ name: 'ByDesign', displayName: 'ByDesign', host: 'mcp.bydesign.io', icon: null, status, canSignIn: true })
const base = { connectingKey: null, onConnect: () => {}, onAdd: () => {}, onBack: () => {} }

describe('the MCP servers a coworker registered itself', () => {
    it('lists one beside the apps, even with no app at all', async () => {
        await render(<CoworkerApps {...base} apps={[]} servers={[byDesign('connected')]} />)
        expect(screen.getByText('ByDesign')).toBeTruthy()
        expect(screen.getByText('Custom MCP server · mcp.bydesign.io')).toBeTruthy()
        expect(screen.queryByText('No app yet.')).toBeNull()
    })

    it('signs in again to a server that answers, and removes it', async () => {
        const onServerSignIn = jest.fn()
        const onServerRemove = jest.fn()
        await render(<CoworkerApps {...base} apps={[]} servers={[byDesign('connected')]} onServerSignIn={onServerSignIn} onServerRemove={onServerRemove} />)
        await fireEvent.press(screen.getByLabelText('Sign in again'))
        expect(onServerSignIn).toHaveBeenCalledWith(byDesign('connected'))
        await fireEvent.press(screen.getByLabelText('Remove'))
        expect(onServerRemove).toHaveBeenCalledWith(byDesign('connected'))
    })

    it('offers Connect on a server waiting on its sign-in, and no second sign-in in its menu', async () => {
        const onServerSignIn = jest.fn()
        await render(<CoworkerApps {...base} apps={[]} servers={[byDesign('needs_auth')]} onServerSignIn={onServerSignIn} />)
        expect(screen.getByText('Needs sign-in')).toBeTruthy()
        expect(screen.queryByLabelText('Sign in again')).toBeNull()
        await fireEvent.press(screen.getByLabelText('Connect'))
        expect(onServerSignIn).toHaveBeenCalledTimes(1)
    })

    it('offers no fresh sign-in on a server that does not answer, only its removal', async () => {
        await render(<CoworkerApps {...base} apps={[]} servers={[byDesign('error')]} />)
        expect(screen.getByText('Error')).toBeTruthy()
        expect(screen.queryByLabelText('Sign in again')).toBeNull()
        expect(screen.getByLabelText('Remove')).toBeTruthy()
    })

    it('offers nothing to change to someone who only uses the coworker', async () => {
        await render(<CoworkerApps {...base} apps={[]} servers={[byDesign('connected')]} lock={{ locked: true, reason: BOX_MANAGE_REASON }} />)
        expect(screen.getByText('ByDesign')).toBeTruthy()
        expect(screen.queryByLabelText('Remove')).toBeNull()
    })

    it('says the coworker has no app only once its servers are known to be none', async () => {
        await render(<CoworkerApps {...base} apps={[]} servers={null} />)
        expect(screen.queryByText('No app yet.')).toBeNull()
        await render(<CoworkerApps {...base} apps={[]} servers={[]} />)
        expect(screen.getByText('No app yet.')).toBeTruthy()
    })
})
