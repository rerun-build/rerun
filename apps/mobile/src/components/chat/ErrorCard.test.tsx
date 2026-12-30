import { fireEvent, render, screen } from '@testing-library/react-native'

import { ErrorCard } from './ErrorCard'

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))
let mockFeatures: Record<string, boolean> | undefined
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: { workspace: { features: mockFeatures } } }) }))
jest.mock('@/store/useStoreBilling', () => ({ usePurchaseSheet: () => null }))

const SIGNED_OUT = 'claude 401: {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}'
const SESSION_LIMIT = "You've hit your session limit · resets 4pm"
const CREDITS = '402 Payment Required: {"error":"rerun_budget_exhausted"}'
const THINKING_REPLAY = 'ProviderRefusedError: Provider returned error: messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.'
const GOOGLE_QUOTA = 'AI_RetryError: Failed after 3 attempts. Last error: You exceeded your current quota, please check your plan and billing details. '
const GEMINI_NO_FREE_TIER = `${GOOGLE_QUOTA}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-4-carbon, description: Generate content requests per minute limit exceeded on Free Tier.\nPlease retry in 20m53s.`
const GEMINI_PER_MINUTE = `${GOOGLE_QUOTA}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_input_token_count, limit: 250000, model: gemini-3.5-flash-lite, description: Generate content input tokens per minute limit exceeded on Free Tier.\nPlease retry in 16s.`
const TOOL_LOOP = 'Stopped: the coworker called mcp_search 20 times in a row with the same input and got the same answer each time.'

const actions = () => ({ onRetry: jest.fn(), onReconnect: jest.fn(), onSwitchModel: jest.fn(), onConnect: jest.fn() })

describe('ErrorCard', () => {
    beforeEach(() => {
        mockFeatures = undefined
    })

    it('offers to sign in again rather than a retry that would be refused the same way', async () => {
        const handlers = actions()
        await render(<ErrorCard message={SIGNED_OUT} {...handlers} />)
        expect(screen.queryByText('Try again')).toBeNull()
        await fireEvent.press(screen.getByText('Reconnect'))
        expect(handlers.onReconnect).toHaveBeenCalled()
    })

    it('offers to put the error away only where it is given the means to', async () => {
        const onClear = jest.fn()
        const { rerender } = await render(<ErrorCard message={SESSION_LIMIT} {...actions()} />)
        expect(screen.queryByText('Clear the error')).toBeNull()
        await rerender(<ErrorCard message={SESSION_LIMIT} {...actions()} onClear={onClear} />)
        await fireEvent.press(screen.getByText('Clear the error'))
        expect(onClear).toHaveBeenCalledTimes(1)
    })

    it('sends a spent plan to another model', async () => {
        const handlers = actions()
        await render(<ErrorCard message={SESSION_LIMIT} {...handlers} />)
        await fireEvent.press(screen.getByText('Switch model'))
        expect(handlers.onSwitchModel).toHaveBeenCalled()
    })

    it('answers used-up credits with the two plans and nothing to buy', async () => {
        const handlers = actions()
        await render(<ErrorCard message={CREDITS} {...handlers} />)
        await fireEvent.press(screen.getByText('Connect ChatGPT'))
        expect(handlers.onConnect).toHaveBeenCalledWith('codex')
        expect(screen.queryByText(/Top up|Subscribe/)).toBeNull()
    })

    it('adds credit through the store where it sells it, beside the two plans', async () => {
        const onAddCredit = jest.fn()
        const { rerender } = await render(<ErrorCard message={CREDITS} {...actions()} />)
        expect(screen.queryByText('Add credit')).toBeNull()
        await rerender(<ErrorCard message={CREDITS} {...actions()} onAddCredit={onAddCredit} />)
        expect(screen.getByText('Connect Claude')).toBeTruthy()
        await fireEvent.press(screen.getByText('Add credit'))
        expect(onAddCredit).toHaveBeenCalledTimes(1)
    })

    it('says there is no AI, and never a word of credits, once the organization closed them', async () => {
        mockFeatures = { credits: false }
        const { rerender } = await render(<ErrorCard message={CREDITS} {...actions()} onAddCredit={jest.fn()} />)
        expect(screen.getByText('No AI to run on')).toBeTruthy()
        expect(screen.getByText('Connect Claude')).toBeTruthy()
        expect(screen.queryByText(/credit/i)).toBeNull()
        await rerender(<ErrorCard message={CREDITS} {...actions()} onConnect={undefined} />)
        expect(screen.queryByText('Connect Claude')).toBeNull()
        expect(screen.queryByText(/credit/i)).toBeNull()
    })

    it('offers no credit to an error that is not about credit', async () => {
        await render(<ErrorCard message={SESSION_LIMIT} {...actions()} onAddCredit={jest.fn()} />)
        expect(screen.queryByText('Add credit')).toBeNull()
    })

    it('retries a rejected thinking replay rather than sending it to another model', async () => {
        const handlers = actions()
        await render(<ErrorCard message={THINKING_REPLAY} {...handlers} />)
        expect(screen.getByText('The run could not continue')).toBeTruthy()
        expect(screen.queryByText('Switch model')).toBeNull()
        await fireEvent.press(screen.getByText('Try again'))
        expect(handlers.onRetry).toHaveBeenCalled()
    })

    it('offers a stronger model and a retry to a run stopped in a loop', async () => {
        const handlers = actions()
        await render(<ErrorCard message={TOOL_LOOP} {...handlers} />)
        expect(screen.getByText('Coworker stuck in a loop')).toBeTruthy()
        expect(screen.getByText('Try again')).toBeTruthy()
        await fireEvent.press(screen.getByText('Switch model'))
        expect(handlers.onSwitchModel).toHaveBeenCalled()
    })

    it('names a Gemini model Google leaves out of the free tier, and sends it to another model', async () => {
        const handlers = actions()
        await render(<ErrorCard message={GEMINI_NO_FREE_TIER} {...handlers} />)
        expect(screen.getByText("Gemini 4 Carbon isn't in Google's free tier")).toBeTruthy()
        expect(screen.getByText("Google's free tier doesn't include Gemini 4 Carbon. Turn on billing for your AI Studio key, or pick another model.")).toBeTruthy()
        await fireEvent.press(screen.getByText('Switch model'))
        expect(handlers.onSwitchModel).toHaveBeenCalled()
    })

    it('reads Google’s per-minute limit as a provider to retry in a moment', async () => {
        await render(<ErrorCard message={GEMINI_PER_MINUTE} {...actions()} />)
        expect(screen.getByText('Provider overloaded')).toBeTruthy()
        expect(screen.queryByText(/usage limit/i)).toBeNull()
    })

    it('falls back to Try again where the screen offers no fix', async () => {
        const onRetry = jest.fn()
        await render(<ErrorCard message={SIGNED_OUT} onRetry={onRetry} />)
        await fireEvent.press(screen.getByText('Try again'))
        expect(onRetry).toHaveBeenCalled()
    })
})
