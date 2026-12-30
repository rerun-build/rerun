import { fireEvent, render, screen } from '@testing-library/react-native'

import { systemRowOf } from '@/components/inbox/inbox'
import { SystemMessageRow } from '@/components/inbox/SystemMessageRow'

jest.mock('@/components/ui/ProviderLogo', () => ({ ProviderLogo: () => null }))
jest.mock('@/components/ui/SwipeAction', () => ({ SwipeAction: ({ children }: { children: React.ReactNode }) => children }))

let mockEntries: object[] = []
jest.mock('@/data/useWhatsNew', () => ({ useWhatsNew: () => ({ entries: mockEntries }) }))

const row = (destination: string) => systemRowOf({ id: 'n-1', title: 'Google is suspending accounts', message: 'Switch your coworkers to another connection.', action: { label: 'Open AI providers', destination, url: null }, createdAt: '2026-12-30T10:00:00Z' })

describe('SystemMessageRow', () => {
    it('unfolds its whole text in place without closing the message', async () => {
        const onMarkRead = jest.fn()
        await render(<SystemMessageRow item={row('ai_providers')} onAct={() => {}} onMarkRead={onMarkRead} />)
        expect(screen.getByText('Switch your coworkers to another connection.').props.numberOfLines).toBe(2)
        expect(screen.queryByText('Got it')).toBeNull()

        await fireEvent.press(screen.getByText('Google is suspending accounts'))
        expect(screen.getByText('Switch your coworkers to another connection.').props.numberOfLines).toBeUndefined()
        expect(onMarkRead).not.toHaveBeenCalled()

        await fireEvent.press(screen.getByText('Got it'))
        expect(onMarkRead).toHaveBeenCalledWith(row('ai_providers'))
    })

    it('acts from its button', async () => {
        const onAct = jest.fn()
        await render(<SystemMessageRow item={row('ai_providers')} onAct={onAct} onMarkRead={() => {}} />)
        await fireEvent.press(screen.getByText('Open AI providers'))
        expect(onAct).toHaveBeenCalledWith(row('ai_providers'))
    })

    it('offers What’s new only when there are announcements to read', async () => {
        mockEntries = []
        const { rerender } = await render(<SystemMessageRow item={row('whats_new')} onAct={() => {}} onMarkRead={() => {}} />)
        expect(screen.queryByText('Open AI providers')).toBeNull()

        mockEntries = [{ id: 'c-1' }]
        await rerender(<SystemMessageRow item={row('whats_new')} onAct={() => {}} onMarkRead={() => {}} />)
        expect(screen.getByText('Open AI providers')).toBeTruthy()
    })

    it('has no button for a screen this build does not know', async () => {
        await render(<SystemMessageRow item={row('moon')} onAct={() => {}} onMarkRead={() => {}} />)
        expect(screen.queryByText('Open AI providers')).toBeNull()
    })
})
