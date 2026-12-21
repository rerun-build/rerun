import { act, renderHook } from '@testing-library/react-native'
import type { NativeScrollEvent } from 'react-native'

import { BLUR_ABOVE_FOOTER, useThreadScroll } from '@/components/chat/useThreadScroll'

jest.mock('@/components/chat/useKeyboardShown', () => ({ useKeyboardShown: () => {} }))

const VIEWPORT = 800
const FOOTER = 200
const TRANSCRIPT = 1768

const contentWith = (footer: number) => TRANSCRIPT + footer + BLUR_ABOVE_FOOTER

async function openGeneral(footerHeight: number) {
    const scrollTo = jest.fn()
    const scrollToEnd = jest.fn()
    const hook = await renderHook((props: { footerHeight: number }) => useThreadScroll({ history: 'ready', messageCount: 12, topInset: 59, footerHeight: props.footerHeight }), { initialProps: { footerHeight } })
    ;(hook.result.current.scroll as { current: unknown }).current = { scrollTo, scrollToEnd, getInnerViewRef: () => null }
    await act(async () => hook.result.current.onViewport(VIEWPORT))
    return { ...hook, scrollTo, scrollToEnd }
}

function scrolledTo(offset: number, content: number) {
    return { contentOffset: { x: 0, y: offset }, contentSize: { width: 390, height: content }, layoutMeasurement: { width: 390, height: VIEWPORT } } as NativeScrollEvent
}

async function leaveAt(offset: number, content: number) {
    const visit = await openGeneral(FOOTER)
    await act(async () => {
        visit.result.current.onContentHeight(content)
        visit.result.current.onDragStart()
        visit.result.current.onScroll(scrolledTo(offset, content))
    })
    await visit.unmount()
}

// Coming back, the transcript kept on the phone is drawn before the footer is measured; the
// suggestions and Continue come after.
async function comeBack() {
    const visit = await openGeneral(0)
    await act(async () => visit.result.current.onContentHeight(contentWith(0)))
    await visit.rerender({ footerHeight: FOOTER })
    await act(async () => visit.result.current.onContentHeight(contentWith(FOOTER)))
    return visit
}

describe('a conversation the person comes back to', () => {
    it('opens on its last message when it was left a little above its end', async () => {
        await leaveAt(contentWith(FOOTER) - VIEWPORT - BLUR_ABOVE_FOOTER - 100, contentWith(FOOTER))
        const visit = await comeBack()
        expect(visit.scrollTo).not.toHaveBeenCalled()
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(2)
        expect(visit.result.current.atBottom).toBe(true)
    })

    it('opens on its last message when it was left far above, among older pages', async () => {
        await leaveAt(200, contentWith(FOOTER) + 3000)
        const visit = await comeBack()
        expect(visit.scrollTo).not.toHaveBeenCalled()
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(2)
    })
})
