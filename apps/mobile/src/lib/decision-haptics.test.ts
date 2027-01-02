import { decisionHaptic } from '@/lib/decision-haptics'

const mockImpact = jest.fn()
const mockNotification = jest.fn()
jest.mock('@/lib/haptics', () => ({
    impactAsync: (...args: unknown[]) => mockImpact(...args),
    notificationAsync: (...args: unknown[]) => mockNotification(...args),
    ImpactFeedbackStyle: { Light: 'light' },
    NotificationFeedbackType: { Success: 'success' },
}))

describe('decisionHaptic', () => {
    beforeEach(() => {
        mockImpact.mockClear()
        mockNotification.mockClear()
    })

    it('plays the success of a thing done on a yes', () => {
        decisionHaptic(true)
        expect(mockNotification.mock.calls).toEqual([['success']])
        expect(mockImpact).not.toHaveBeenCalled()
    })

    it('plays a light tap on a no, never an error', () => {
        decisionHaptic(false)
        expect(mockImpact.mock.calls).toEqual([['light']])
        expect(mockNotification).not.toHaveBeenCalled()
    })
})
