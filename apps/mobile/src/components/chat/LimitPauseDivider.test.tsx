import { fireEvent, render, screen } from '@testing-library/react-native'

import { LimitPauseDivider } from './LimitPauseDivider'

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: null }) }))

const CHATGPT_LIMIT = "You've hit your usage limit. Upgrade to Pro or try again at 4:44 PM."
const NOW = new Date(2026, 11, 4, 10, 0)
const at = (hours: number) => new Date(NOW.getTime() + hours * 60 * 60_000).toISOString()

describe('LimitPauseDivider', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.setSystemTime(NOW)
    })
    afterEach(() => jest.useRealTimers())

    it('says the plan ran out and when the coworker carries on, with a way to switch now', async () => {
        const onSwitchModel = jest.fn()
        await render(<LimitPauseDivider message={CHATGPT_LIMIT} resumesAt={at(2)} onSwitchModel={onSwitchModel} />)
        expect(screen.getByText(/^ChatGPT usage limit reached$/)).toBeTruthy()
        expect(screen.getByText(/^resumes at /)).toBeTruthy()
        await fireEvent.press(screen.getByText('Switch model'))
        expect(onSwitchModel).toHaveBeenCalled()
    })

    it('names the day when the plan resets on another one', async () => {
        await render(<LimitPauseDivider message={CHATGPT_LIMIT} resumesAt={at(48)} />)
        expect(screen.getByText(/^resumes Dec 6, /)).toBeTruthy()
        expect(screen.queryByText('Switch model')).toBeNull()
    })

    it('still says when it carries on in a conversation opened after the run stopped', async () => {
        await render(<LimitPauseDivider resumesAt={at(2)} />)
        expect(screen.getByText(/^resumes at /)).toBeTruthy()
    })

    it('says it is resuming once the reset time has passed', async () => {
        await render(<LimitPauseDivider message={CHATGPT_LIMIT} resumesAt={at(-0.1)} />)
        expect(screen.getByText('resuming now')).toBeTruthy()
    })
})
