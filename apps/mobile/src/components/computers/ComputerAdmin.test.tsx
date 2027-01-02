import mobileSettings from '@rerun/i18n/messages/en/mobileSettings.json'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ComponentProps } from 'react'
import { IntlProvider } from 'use-intl'

import { ComputerAdmin } from '@/components/computers/ComputerAdmin'
import { showActionSheet } from '@/components/ui/system-dialogs'

jest.mock('@/components/ui/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/ui/NativeMenu', () => jest.requireActual('@/test/native-menu').openNativeMenu())
jest.mock('@/components/ui/system-dialogs', () => ({ showActionSheet: jest.fn() }))

type Props = ComponentProps<typeof ComputerAdmin>

const OFF: Props['admin'] = { on: false, until: null, mine: true, ready: true, pending: false, ownerName: 'Léa' }

async function show(admin: Partial<Props['admin']> = {}, fullAccess = false) {
    const props: Props = { computerName: 'Studio', admin: { ...OFF, ...admin }, fullAccess, onChange: jest.fn() }
    await render(
        <IntlProvider locale="en" messages={{ mobileSettings } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <ComputerAdmin {...props} />
        </IntlProvider>,
    )
    return props
}

const toggle = (on: boolean) => fireEvent(screen.getByTestId('computer-admin'), 'valueChange', on)

describe('ComputerAdmin', () => {
    beforeEach(() => jest.mocked(showActionSheet).mockReset())

    it('asks for how long before it turns on, and does nothing on Cancel', async () => {
        const props = await show()
        await toggle(true)
        expect(props.onChange).not.toHaveBeenCalled()
        const [request, choose] = jest.mocked(showActionSheet).mock.calls[0]
        expect(request).toMatchObject({ title: 'Turn on Admin commands on Studio?', options: ['For 1 hour', 'Until tonight', 'For 7 days', 'No end date', 'Cancel'] })
        choose(4)
        expect(props.onChange).not.toHaveBeenCalled()
        choose(3)
        expect(props.onChange).toHaveBeenCalledWith({ on: true, until: null })
    })

    it('turns off at once, even on a computer no longer ready', async () => {
        const props = await show({ on: true, ready: false })
        await toggle(false)
        expect(props.onChange).toHaveBeenCalledWith({ on: false, until: null })
    })

    it('is locked for anyone else, and until the password is kept there', async () => {
        await show({ mine: false })
        expect(screen.getByText('Only Léa, who linked it, can change this')).toBeTruthy()
        expect(screen.getByTestId('computer-admin').props.disabled ?? screen.getByTestId('computer-admin').props.accessibilityState?.disabled).toBe(true)
        await screen.unmount()
        await show({ ready: false })
        expect(screen.getByText(/save its password/)).toBeTruthy()
    })

    it('warns of Full access while on', async () => {
        await show({ on: true }, true)
        expect(screen.getByText('Full access: sudo runs without asking')).toBeTruthy()
    })
})
