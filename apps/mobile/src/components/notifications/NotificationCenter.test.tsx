import mobileSettings from '@rerun/i18n/messages/en/mobileSettings.json'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { PermissionStatus } from 'expo-notifications'
import type { ComponentProps } from 'react'
import { IntlProvider } from 'use-intl'

import { NotificationCenter } from '@/components/notifications/NotificationCenter'

type Props = ComponentProps<typeof NotificationCenter>

async function show(patch: Partial<Props>) {
    const props: Props = { prefs: null, failed: true, coworkers: null, push: 'granted' as PermissionStatus, pushOn: null, pushLoading: false, pushFailed: false, workspaceName: 'Atelier Nord', onEnablePush: jest.fn(), onDisablePush: jest.fn(), onOpenSettings: jest.fn(), onPatch: jest.fn(), onOpenCoworker: jest.fn(), ...patch }
    await render(
        <IntlProvider locale="en" messages={{ mobileSettings } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <NotificationCenter {...props} />
        </IntlProvider>,
    )
    return props
}

// RER-840: allowed on the phone, push is turned on and off one workspace at a time.
describe('NotificationCenter push', () => {
    it('turns push off for the open workspace only', async () => {
        const props = await show({ pushOn: true })
        expect(screen.getByText(/rings for Atelier Nord/)).toBeTruthy()
        fireEvent(screen.getByTestId('switch-push'), 'valueChange', false)
        expect(props.onDisablePush).toHaveBeenCalled()
        expect(props.onEnablePush).not.toHaveBeenCalled()
    })

    it('turns push on in a workspace it is off in, the phone already allowing it', async () => {
        const props = await show({ pushOn: false })
        expect(screen.getByText(/Nothing from Atelier Nord reaches/)).toBeTruthy()
        fireEvent(screen.getByTestId('switch-push'), 'valueChange', true)
        expect(props.onEnablePush).toHaveBeenCalled()
    })

    it('asks the phone first', async () => {
        await show({ push: 'undetermined' as PermissionStatus, pushOn: null })
        expect(screen.getByText('Turn on')).toBeTruthy()
        expect(screen.queryByTestId('switch-push')).toBeNull()
    })

    it('holds the place of the switch while the hub answers', async () => {
        await show({ pushLoading: true })
        expect(screen.getByTestId('push-skeleton')).toBeTruthy()
        expect(screen.queryByTestId('switch-push')).toBeNull()
    })

    it('keeps a switch that asks again when the hub did not answer', async () => {
        const props = await show({ pushFailed: true })
        expect(screen.getByText(mobileSettings.notifications.loadFailed)).toBeTruthy()
        fireEvent(screen.getByTestId('switch-push'), 'valueChange', true)
        expect(props.onEnablePush).toHaveBeenCalled()
    })

    it('shows no switch where the phone has no token', async () => {
        await show({ push: 'granted' as PermissionStatus, pushOn: null })
        expect(screen.queryByTestId('switch-push')).toBeNull()
    })
})
