import mobileSettings from '@rerun/i18n/messages/en/mobileSettings.json'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ComponentProps, ReactNode } from 'react'
import { IntlProvider } from 'use-intl'

import { ComputerApprovals } from '@/components/computers/ComputerApprovals'

jest.mock('@/components/ui/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/ui/CoworkerAvatar', () => ({ CoworkerAvatar: () => null }))
jest.mock('@/components/ui/NativeMenu', () => {
    const { Text, View } = jest.requireActual('react-native')
    return {
        NativeMenu: ({ trigger, children }: { trigger: ReactNode; children?: ReactNode }) => (
            <View>
                {trigger}
                {children}
            </View>
        ),
        MenuItem: ({ label, onPress }: { label: string; onPress: () => void }) => <Text onPress={onPress}>{`item:${label}`}</Text>,
        MenuToggle: ({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: () => void }) => <Text onPress={onChange}>{`toggle:${label}${isOn ? ' (on)' : ''}`}</Text>,
    }
})

type Props = ComponentProps<typeof ComputerApprovals>

const COWORKERS: Props['coworkers'] = [
    { id: 'foreman', kind: 'foreman', name: 'Chief of Staff', status: 'idle' },
    { id: 'scout', kind: 'coworker', name: 'Scout', status: 'idle' },
]

async function show(patch: Partial<Props> = {}) {
    const props: Props = { settings: { mode: 'ask', coworkers: [{ agentId: 'scout', mode: 'full', expiresAt: null }], askAlways: ['git'] }, coworkers: COWORKERS, lockedReason: null, onChange: jest.fn(), ...patch }
    await render(
        <IntlProvider locale="en" messages={{ mobileSettings } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <ComputerApprovals {...props} />
        </IntlProvider>,
    )
    return props
}

describe('ComputerApprovals', () => {
    it('lists a coworker with its own mode, and what always asks', async () => {
        await show()
        expect(screen.getByText('Every other coworker follows Ask every time')).toBeTruthy()
        expect(screen.getByText('Scout')).toBeTruthy()
        expect(screen.getByText('toggle:Full access (on)')).toBeTruthy()
        expect(screen.getAllByText('No end date').length).toBeGreaterThan(0)
        expect(screen.getByText('git')).toBeTruthy()
    })

    it('adds a coworker in full access, with no end date', async () => {
        const props = await show()
        await fireEvent.press(screen.getByText('item:Chief of Staff'))
        expect(props.onChange).toHaveBeenCalledWith({ coworkers: [{ agentId: 'scout', mode: 'full', expiresAt: null }, { agentId: 'foreman', mode: 'full', expiresAt: null }] })
    })

    it('changes the mode, and gives the coworker back to the computer', async () => {
        const props = await show()
        await fireEvent.press(screen.getByText('toggle:Ask, then remember'))
        expect(props.onChange).toHaveBeenCalledWith({ coworkers: [{ agentId: 'scout', mode: 'remember', expiresAt: null }] })
        await fireEvent.press(screen.getByLabelText("Back to the computer's mode"))
        expect(props.onChange).toHaveBeenLastCalledWith({ coworkers: [] })
    })

    it('says an access has ended, and drops Always asks with it', async () => {
        await show({ settings: { mode: 'ask', coworkers: [{ agentId: 'scout', mode: 'full', expiresAt: '2020-01-01T00:00:00.000Z' }], askAlways: ['git'] } })
        expect(screen.getByText('Ended')).toBeTruthy()
        expect(screen.queryByText('Always asks')).toBeNull()
    })

    it('changes nothing for a member who did not link the computer', async () => {
        await show({ lockedReason: 'Only an admin or the person who linked it can change this' })
        expect(screen.queryByText('item:Chief of Staff')).toBeNull()
        expect(screen.queryByLabelText("Back to the computer's mode")).toBeNull()
        expect(screen.getByText('Only an admin or the person who linked it can change this')).toBeTruthy()
    })
})
