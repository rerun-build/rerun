import { act, renderHook } from '@testing-library/react-native'

import { foldedAt, useChatHeaderFold } from './ChatHeaderFold'

describe('the fold of the chat header', () => {
    it('folds past 56 points from the top and opens again only back within 16', () => {
        expect(foldedAt(false, 40)).toBe(false)
        expect(foldedAt(false, 57)).toBe(true)
        expect(foldedAt(true, 30)).toBe(true)
        expect(foldedAt(true, 16)).toBe(false)
    })

    it('follows the scroll, and stays folded while the keyboard is up', async () => {
        const { result, rerender } = await renderHook(({ keyboardUp }: { keyboardUp: boolean }) => useChatHeaderFold(keyboardUp), { initialProps: { keyboardUp: false } })
        expect(result.current.folded).toBe(false)
        await act(() => result.current.onScroll(400))
        expect(result.current.folded).toBe(true)
        await act(() => result.current.onScroll(0))
        expect(result.current.folded).toBe(false)
        await rerender({ keyboardUp: true })
        expect(result.current.folded).toBe(true)
    })
})
