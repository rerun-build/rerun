import { HITL_CANCELLED, parseHitlReply, type HealthKind } from '@rerun/contracts'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { HealthWidget } from './HealthWidget'

const mockShare = jest.fn<Promise<HealthKind[] | null>, [readonly HealthKind[], unknown]>()
const mockPick = jest.fn()
let mockShared: { kinds: HealthKind[] } | null = null

jest.mock('@/lib/haptics', () => ({ selectionAsync: jest.fn() }))
jest.mock('@/components/ui/BorderBeam', () => ({ BorderBeam: () => null }))
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }))
jest.mock('expo-image', () => ({ Image: () => null }))
jest.mock('@/data/useBrand', () => ({ useBrandName: () => 'Rerun', useLegalUrl: () => 'https://rerun.test/privacy' }))
jest.mock('@/health/reader', () => ({ healthReader: { source: 'apple-health', openStore: jest.fn(), openSettings: jest.fn() } }))
jest.mock('@/components/health/useHealthSharing', () => ({
    useHealthSharing: (asked: HealthKind[]) => ({ shared: mockShared, access: { everyone: false, agentIds: ['leo'] }, sharing: { phase: 'off', kinds: mockShared?.kinds ?? asked, notAllowed: [], latest: {}, syncedAgo: null, notice: null }, pick: mockPick, share: mockShare }),
}))

const props = () => ({ pending: { kind: 'health' as const, toolCallId: 'call-1', input: { reason: 'To plan your week.', kinds: ['steps', 'sleep'] }, output: { status: 'delivered' } }, onAnswer: jest.fn(), onDismiss: jest.fn(), agentId: 'maya', coworkerName: 'Maya', webUrl: 'https://app.test/c/1' })

beforeEach(() => {
    jest.clearAllMocks()
    mockShared = null
})

describe('HealthWidget', () => {
    it('lets this coworker in next to the ones that already read, and answers once the days are sent', async () => {
        let sent: (kinds: HealthKind[]) => void = () => {}
        mockShare.mockReturnValue(new Promise(resolve => (sent = resolve)))
        const card = props()
        await render(<HealthWidget {...card} />)
        expect(screen.getByText('Maya needs your health data')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Share'))
        expect(mockShare).toHaveBeenCalledWith(['steps', 'sleep'], { everyone: false, agentIds: ['leo', 'maya'] })
        expect(card.onAnswer).not.toHaveBeenCalled()
        sent(['steps'])
        await waitFor(() => expect(card.onAnswer).toHaveBeenCalledTimes(1))
        expect(parseHitlReply(card.onAnswer.mock.calls[0][0])).toEqual({ kind: 'health', source: 'apple-health', kinds: ['steps'] })
    })

    it('keeps waiting when the phone refused', async () => {
        mockShare.mockResolvedValue(null)
        const card = props()
        await render(<HealthWidget {...card} />)
        await fireEvent.press(screen.getByLabelText('Share'))
        await waitFor(() => expect(mockShare).toHaveBeenCalled())
        expect(card.onAnswer).not.toHaveBeenCalled()
    })

    it('goes on without it on Not now', async () => {
        const card = props()
        await render(<HealthWidget {...card} />)
        await fireEvent.press(screen.getByLabelText('Not now'))
        expect(card.onAnswer).toHaveBeenCalledWith(HITL_CANCELLED.health)
        expect(mockShare).not.toHaveBeenCalled()
    })

    it('never turns off from a chat what is shared already', async () => {
        mockShared = { kinds: ['steps'] }
        await render(<HealthWidget {...props()} />)
        await fireEvent.press(screen.getByRole('checkbox', { name: 'Steps' }))
        expect(mockPick).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByRole('checkbox', { name: 'Sleep' }))
        expect(mockPick).toHaveBeenCalledWith('sleep', true)
    })
})
