import type { Meeting } from '@rerun/contracts'
import mobileCards from '@rerun/i18n/messages/en/mobileCards.json'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { IntlProvider } from 'use-intl'

import { ApiError } from '@/api/client'
import { MeetingBlockView, MeetingCardView, MeetingNeedsMachineView } from '@/components/chat/cards/MeetingCardView'

const mockCaller: { current: unknown } = { current: null }
const mockFetchMeeting = jest.fn()
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller.current }))
jest.mock('@/api/meetings', () => ({ fetchMeeting: (...args: unknown[]) => mockFetchMeeting(...args), actOnMeeting: jest.fn() }))

const meeting = (patch: Partial<Meeting>): Meeting => ({ id: 'm1', agentId: 'a1', provider: 'meet', title: 'Weekly pipeline review', url: 'https://meet.google.com/abc-defg-hij', state: 'live', events: [], ...patch })

async function show(shown: Meeting, handlers: { onLeave?: () => void; onRetry?: () => void } = {}) {
    await render(
        <IntlProvider locale="en" messages={{ mobileCards } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <MeetingBlockView meeting={shown} busy={false} onOpen={() => {}} onLeave={handlers.onLeave ?? (() => {})} onRetry={handlers.onRetry ?? (() => {})} />
        </IntlProvider>,
    )
}

describe('MeetingBlockView', () => {
    it('shows the steps of the call, and Leave while it goes on', async () => {
        const onLeave = jest.fn()
        await show(meeting({ events: [{ at: '2026-12-17T14:00:00.000Z', kind: 'waiting' }, { at: '2026-12-17T14:07:00.000Z', kind: 'posted', text: 'The deck is in Sales.' }] }), { onLeave })
        expect(screen.getByText('Waiting to be let in')).toBeTruthy()
        expect(screen.getByText('The deck is in Sales.')).toBeTruthy()
        fireEvent.press(screen.getByLabelText('Leave'))
        expect(onLeave).toHaveBeenCalled()
    })

    it('says why it could not join and offers Try again', async () => {
        const onRetry = jest.fn()
        await show(meeting({ state: 'failed', failure: 'denied', events: [{ at: '2026-12-17T14:10:00.000Z', kind: 'failed' }] }), { onRetry })
        expect(screen.getByText("The host didn't let it in")).toBeTruthy()
        fireEvent.press(screen.getByText('Try again'))
        expect(onRetry).toHaveBeenCalled()
        expect(screen.queryByLabelText('Leave')).toBeNull()
    })

    it('shows the summary and its actions once the call is over', async () => {
        await show(meeting({ state: 'ended', elapsedMs: 42 * 60_000, events: [{ at: '2026-12-17T14:42:00.000Z', kind: 'left' }], recap: { summary: 'Renewal pushed to January.', actions: ['Send Acme the offer'] } }))
        expect(screen.getByText('Renewal pushed to January.')).toBeTruthy()
        expect(screen.getByText('1 action')).toBeTruthy()
        expect(screen.getByText(/42 min/)).toBeTruthy()
    })
})

describe('MeetingCardView', () => {
    const started = { meetingId: 'm1', agentId: 'a1', provider: 'meet' as const, title: 'Weekly pipeline review', url: 'https://meet.google.com/abc-defg-hij' }

    beforeEach(() => {
        jest.useFakeTimers()
        mockCaller.current = { token: 't' }
        mockFetchMeeting.mockReset()
    })
    afterEach(() => {
        jest.useRealTimers()
        mockCaller.current = null
    })

    async function mount(card: typeof started & { joinAt?: string }) {
        await render(
            <IntlProvider locale="en" messages={{ mobileCards } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
                <MeetingCardView started={card} />
            </IntlProvider>,
        )
        await act(async () => {
            await jest.advanceTimersByTimeAsync(16_000)
        })
    }

    it('stops reading a meeting the hub no longer finds', async () => {
        mockFetchMeeting.mockRejectedValue(new ApiError(404, 'Not found'))
        await mount(started)
        expect(mockFetchMeeting).toHaveBeenCalledTimes(1)
    })

    it('reads a call planned for later rarely, and one going on every few seconds', async () => {
        mockFetchMeeting.mockResolvedValue(meeting({ state: 'joining' }))
        await mount({ ...started, joinAt: new Date(Date.now() + 86_400_000).toISOString() })
        expect(mockFetchMeeting).toHaveBeenCalledTimes(1)
        mockFetchMeeting.mockClear()
        mockFetchMeeting.mockResolvedValue(meeting({ state: 'live' }))
        await mount(started)
        expect(mockFetchMeeting.mock.calls.length).toBeGreaterThanOrEqual(3)
    })
})

describe('MeetingNeedsMachineView', () => {
    it('names the machine that runs calls, with nothing to buy in the app', async () => {
        await render(
            <IntlProvider locale="en" messages={{ mobileCards } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
                <MeetingNeedsMachineView requiredSize="medium" />
            </IntlProvider>,
        )
        expect(screen.getByText('Available from Medium')).toBeTruthy()
        expect(screen.getByText('Calls need a bigger machine')).toBeTruthy()
        expect(screen.queryByRole('button')).toBeNull()
    })
})

