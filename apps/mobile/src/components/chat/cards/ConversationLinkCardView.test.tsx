import type { ConversationLink } from '@rerun/contracts'
import mobileCards from '@rerun/i18n/messages/en/mobileCards.json'
import mobileCommon from '@rerun/i18n/messages/en/mobileCommon.json'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { IntlProvider } from 'use-intl'

import { ConversationLinkCardView } from '@/components/chat/cards/ConversationLinkCardView'

const stripe: ConversationLink = { id: 'row-1', title: 'Weekly Stripe revenue report', updatedAt: '2026-12-22T09:00:00.000Z', firstMessage: 'Every Monday, pull last week’s Stripe payouts', archived: true }

async function show(links: ConversationLink[], onOpen: (link: ConversationLink) => void = () => {}) {
    await render(
        <IntlProvider locale="en" messages={{ mobileCards, mobileCommon } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <ConversationLinkCardView links={links} onOpen={onOpen} />
        </IntlProvider>,
    )
}

describe('ConversationLinkCardView', () => {
    it('shows each conversation with the message that opened it, and opens the one picked', async () => {
        const onOpen = jest.fn()
        const routine: ConversationLink = { id: 'row-2', title: 'Stripe report', updatedAt: '2026-12-21T09:00:00.000Z', automationName: 'Weekly Stripe report' }
        await show([stripe, routine], onOpen)
        expect(screen.getByText('Every Monday, pull last week’s Stripe payouts')).toBeTruthy()
        expect(screen.getByText('Archived')).toBeTruthy()
        expect(screen.getByText('Weekly Stripe report')).toBeTruthy()
        fireEvent.press(screen.getAllByText('Open')[1])
        expect(onOpen).toHaveBeenCalledWith(routine)
    })

    it('names the coworker a conversation of the Chief of Staff points at', async () => {
        await show([{ ...stripe, archived: false, coworker: { agentId: 'ledger', name: 'Ledger' } }])
        expect(screen.getByText(/^With Ledger · /)).toBeTruthy()
        expect(screen.queryByText('Archived')).toBeNull()
    })
})
