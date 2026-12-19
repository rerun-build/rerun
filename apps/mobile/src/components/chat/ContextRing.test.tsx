import { fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'

import { ContextRing, contextFiguresOf, readContextFigures } from './ContextRing'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, G: () => null, Circle: () => null }))

const stats = { used: 41_000, max: 128_000, usage: { inputTokens: 40_000, outputTokens: 1_000, cachedInputTokens: 30_000 }, model: 'gpt-4o', provider: 'custom' }

describe('ContextRing', () => {
    it('says how full the context is and opens the sheet with its figures', async () => {
        await render(<ContextRing figures={contextFiguresOf(stats, 95_000)!} />)

        await fireEvent.press(screen.getByLabelText('Context used: 32%'))

        const params = (router.push as jest.Mock).mock.calls[0][0].params
        expect(readContextFigures(params)).toEqual({ used: 41_000, max: 128_000, input: 40_000, cached: 30_000, reasoning: 0, output: 1_000, conversation: 95_000 })
    })

    it('carries an unknown conversation total as unknown, not as zero', () => {
        const params = { used: '41000', max: '128000', conversation: '' }
        expect(readContextFigures(params)?.conversation).toBeNull()
    })

    it('shows nothing when the size of the window is not known', () => {
        expect(contextFiguresOf({ ...stats, max: undefined, model: 'a-model-nobody-knows' }, 95_000)).toBeNull()
    })
})
