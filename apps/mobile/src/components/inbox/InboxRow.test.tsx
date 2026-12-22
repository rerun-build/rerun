import { render, screen } from '@testing-library/react-native'

import type { InboxRowItem } from '@/components/inbox/inbox'
import { InboxRow } from '@/components/inbox/InboxRow'

jest.mock('@/components/ui/CoworkerFace', () => ({ CoworkerFace: () => null }))
jest.mock('@/components/inbox/InboxRowDecision', () => {
    const { Text } = jest.requireActual('react-native')
    return { InboxRowDecision: () => <Text accessibilityRole="button">Approve</Text> }
})

const item = { id: 'session-1', sessionId: 'session-1', sessionIds: ['session-1'], agentId: 'scout', agentName: 'Scout', status: 'awaiting_approval', title: 'Leads', message: 'Send the 3 leads?', updatedAt: '2026-12-22T10:00:00Z', count: 1 } as InboxRowItem

describe('InboxRow', () => {
    it("keeps its answers out of the row's button, for VoiceOver to reach them", async () => {
        await render(<InboxRow item={item} onOpen={() => {}} onHold={() => {}} onSettled={() => {}} />)
        const opens = screen.getAllByRole('button').find(node => node.props.accessibilityHint)!
        const answer = screen.getByText('Approve')
        const inside = (node: typeof answer | null): boolean => (!node ? false : node === opens || inside(node.parent))
        expect(inside(answer)).toBe(false)
    })
})
