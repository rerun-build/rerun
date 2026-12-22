import { fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'
import type { ReactNode } from 'react'

import { planLabel, SideRail } from '@/components/home/SideRail'
import { ProvideSide } from '@/components/layout/SideShell'
import { translatorFor } from '@/i18n/translator'

const mockMe = {
    user: { name: 'Ada', email: 'ada@example.com' },
    workspace: { id: 1, name: 'Acme', iconUrl: null, plan: 'pro', subscribed: true } as Record<string, unknown>,
}
const mockWorkspaces = [
    { id: 1, name: 'Acme', iconUrl: null, plan: 'pro', subscribed: true, coworkerCount: 6 },
    { id: 2, name: 'Side project', iconUrl: null, plan: 'free', subscribed: false, coworkerCount: 1 },
]

let mockReferral: { link: string } | null = null
jest.mock('@/data/useReferral', () => ({ useReferral: () => ({ value: mockReferral }) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/NativeMenu', () => {
    const { Pressable, Text } = jest.requireActual('react-native')
    const Menu = ({ trigger, children }: { trigger: ReactNode; children?: ReactNode }) => (
        <>
            {trigger}
            {children}
        </>
    )
    const Item = ({ label, subtitle, onPress, onChange }: { label: string; subtitle?: string; onPress?: () => void; onChange?: () => void }) => (
        <Pressable onPress={onPress ?? onChange}>
            <Text>{subtitle ? `${label} · ${subtitle}` : label}</Text>
        </Pressable>
    )
    return { NativeMenu: Menu, MenuItem: Item, MenuToggle: Item }
})
jest.mock('@/components/home/WorkspaceMenu', () => ({ useWorkspaces: () => mockWorkspaces }))
jest.mock('@/components/home/workspace-logos', () => ({ ...jest.requireActual('@/components/home/workspace-logos'), useWorkspaceLogoFiles: () => new Map() }))
const mockSwitchWorkspace = jest.fn()
const mockSignOut = jest.fn()
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: mockMe, switchWorkspace: mockSwitchWorkspace, signOut: mockSignOut }) }))

describe('the side rail', () => {
    beforeEach(() => {
        jest.mocked(router.push).mockClear()
        mockMe.workspace = { id: 1, name: 'Acme', iconUrl: null, plan: 'pro', subscribed: true }
        mockReferral = null
    })

    it('switches workspace from the system menu, each with its plan', async () => {
        await render(<SideRail />)
        await fireEvent.press(screen.getByText('Side project · No plan · 1 coworker'))
        expect(mockSwitchWorkspace).toHaveBeenCalledWith(2)
        expect(screen.getByText('Acme · Pro · 6 coworkers')).toBeTruthy()
    })

    it("wears the organization's full logo in place of the workspace's icon and name", async () => {
        await render(<SideRail />)
        expect(screen.getByText('Acme')).toBeTruthy()
        mockMe.workspace = { ...mockMe.workspace, brand: { name: 'Nordlys', supportEmail: null, privacyUrl: null, termsUrl: null, wordmark: { light: 'https://cdn.example/light.webp', dark: null } } }
        await render(<SideRail />)
        expect(screen.queryByText('Acme')).toBeNull()
    })

    it('opens the settings, the Brain, and the Vault', async () => {
        await render(<SideRail />)
        await fireEvent.press(screen.getByText('Settings'))
        expect(router.push).toHaveBeenCalledWith('/settings')
        await fireEvent.press(screen.getByText('Brain'))
        expect(router.push).toHaveBeenCalledWith('/brain')
        await fireEvent.press(screen.getByText('Vault and connectors'))
        expect(router.push).toHaveBeenCalledWith('/vault')
    })

    it('invites friends only where the workspace can refer', async () => {
        await render(<SideRail />)
        expect(screen.queryByText('Invite friends')).toBeNull()
        mockReferral = { link: 'https://app.rerun.build/i/ada' }
        await render(<SideRail />)
        await fireEvent.press(screen.getByText('Invite friends'))
        expect(router.push).toHaveBeenCalledWith('/referral')
    })

    it('leaves out what the organization switched off', async () => {
        mockMe.workspace = { ...mockMe.workspace, features: { brain: false, vault: false } }
        await render(<SideRail />)
        expect(screen.queryByText('Brain')).toBeNull()
        expect(screen.queryByText('Vault and connectors')).toBeNull()
        expect(screen.getByText('Coworkers')).toBeTruthy()
    })

    it('leaves out Coworkers beside the list it would bring back, on an iPad on its side', async () => {
        await render(
            <ProvideSide control={{ open: true, show: () => {}, hide: () => {}, docked: true }}>
                <SideRail />
            </ProvideSide>
        )
        expect(screen.queryByText('Coworkers')).toBeNull()
        expect(screen.getByText('Brain')).toBeTruthy()
    })

    it('signs out from the account menu', async () => {
        await render(<SideRail />)
        await fireEvent.press(screen.getByText('Sign out'))
        expect(mockSignOut).toHaveBeenCalled()
    })
})

describe('planLabel', () => {
    const t = translatorFor('mobileHome')
    it('names the plan of a subscribed workspace, says when there is none, and counts its coworkers', () => {
        expect(planLabel({ plan: 'lifetime_restricted', subscribed: true }, t)).toBe('Lifetime')
        expect(planLabel({ plan: 'base', subscribed: true }, t)).toBe('Pro')
        expect(planLabel({ plan: 'pro', subscribed: false }, t)).toBe('No plan')
        expect(planLabel({ plan: 'pro', subscribed: true, coworkerCount: 3 }, t)).toBe('Pro · 3 coworkers')
    })
})
