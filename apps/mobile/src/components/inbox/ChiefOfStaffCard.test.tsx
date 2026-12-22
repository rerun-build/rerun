import { FOREMAN_AGENT_ID, type InboxItem } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { ChiefOfStaffCard } from './ChiefOfStaffCard'

const mockFetchPoints = jest.fn()
const mockCaller = { accessToken: 'token', workspaceId: 7 }
jest.mock('@/api/inbox', () => ({ fetchCheckinPoints: (...args: unknown[]) => mockFetchPoints(...args) }))
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller }))
jest.mock('@/components/ui/CoworkerFace', () => ({ CoworkerFace: () => null }))

const recap: InboxItem = { id: 'cos-1', sessionId: 'cos-1', sessionIds: ['cos-1'], agentId: FOREMAN_AGENT_ID, agentName: 'Chief of Staff', status: 'awaiting_ack', title: 'Invoices keep failing', message: null, updatedAt: '2026-12-22T08:00:00Z', count: 1 }

describe('the Chief of Staff\'s card on the phone', () => {
    beforeEach(() => mockFetchPoints.mockReset())

    it('shows its title and its points once they are read, and opens its conversation', async () => {
        mockFetchPoints.mockResolvedValue(['Three nights in a row', 'Its Stripe sign-in expired'])
        const onOpen = jest.fn()
        await render(<ChiefOfStaffCard recap={recap} onOpen={onOpen} />)
        expect(await screen.findByText('Invoices keep failing')).toBeTruthy()
        expect(screen.getByText('Three nights in a row')).toBeTruthy()
        expect(screen.getByText('Its Stripe sign-in expired')).toBeTruthy()
        expect(mockFetchPoints).toHaveBeenCalledWith(mockCaller, 'cos-1')
        await fireEvent.press(screen.getByText('See details'))
        expect(onOpen).toHaveBeenCalledWith(recap)
    })

    it('shows its title alone when the points cannot be read', async () => {
        mockFetchPoints.mockRejectedValue(new Error('offline'))
        await render(<ChiefOfStaffCard recap={recap} onOpen={jest.fn()} />)
        expect(await screen.findByText('Invoices keep failing')).toBeTruthy()
        expect(screen.getByText('See details')).toBeTruthy()
    })
})
