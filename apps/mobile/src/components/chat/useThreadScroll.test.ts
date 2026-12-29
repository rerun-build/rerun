import { act, renderHook } from '@testing-library/react-native'
import type { NativeScrollEvent } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'

import { FOLDED_HEADER_HEIGHT } from '@/components/chat/ChatHeader'
import { BLUR_ABOVE_FOOTER, useThreadScroll } from '@/components/chat/useThreadScroll'
import { spacing } from '@/theme/tokens'

jest.mock('@/components/chat/useKeyboardShown', () => ({ useKeyboardShown: () => {} }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: jest.fn(() => false) }))

const VIEWPORT = 800
const FOOTER = 200
const TRANSCRIPT = 1768

const contentWith = (footer: number) => TRANSCRIPT + footer + BLUR_ABOVE_FOOTER

beforeEach(() => {
    jest.useFakeTimers()
    jest.mocked(useReducedMotion).mockReturnValue(false)
})
afterEach(() => jest.useRealTimers())

const nextFrame = () => act(async () => jest.runOnlyPendingTimers())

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
    await nextFrame()
    await visit.unmount()
}

// Coming back, the transcript kept on the phone is drawn before the footer is measured; the
// suggestions and Continue come after.
async function comeBack() {
    const visit = await openGeneral(0)
    await act(async () => visit.result.current.onContentHeight(contentWith(0)))
    await nextFrame()
    await visit.rerender({ footerHeight: FOOTER })
    await act(async () => visit.result.current.onContentHeight(contentWith(FOOTER)))
    await nextFrame()
    return visit
}

// A conversation open at its end, its transcript already shown.
async function openAtEnd() {
    const visit = await openGeneral(FOOTER)
    await act(async () => visit.result.current.onContentHeight(contentWith(FOOTER)))
    await nextFrame()
    visit.scrollToEnd.mockClear()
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

describe('a message sent at the end of the thread', () => {
    it('is followed by one scroll however many times the thread grows within a frame', async () => {
        const visit = await openAtEnd()
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 60)
            visit.result.current.onContentHeight(contentWith(FOOTER - 40) + 60)
            visit.result.current.onContentHeight(contentWith(FOOTER - 40) + 110)
        })
        expect(visit.scrollToEnd).not.toHaveBeenCalled()
        await nextFrame()
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(1)
        expect(visit.scrollToEnd).toHaveBeenCalledWith({ animated: true })
    })

    it('comes in without a moving scroll when the system reduces motion', async () => {
        jest.mocked(useReducedMotion).mockReturnValue(true)
        const visit = await openAtEnd()
        await act(async () => visit.result.current.onContentHeight(contentWith(FOOTER) + 60))
        await nextFrame()
        expect(visit.scrollToEnd).toHaveBeenCalledWith({ animated: false })
    })

    it('leaves the thread where it is once the person scrolled up before the frame', async () => {
        const visit = await openAtEnd()
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 60)
            visit.result.current.onDragStart()
            visit.result.current.onScroll(scrolledTo(200, contentWith(FOOTER) + 60))
        })
        await nextFrame()
        expect(visit.scrollToEnd).not.toHaveBeenCalled()
    })
})

describe('a block that comes in and waits on an answer', () => {
    it('is followed to the end when it fits', async () => {
        const visit = await openAtEnd()
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 240)
            visit.result.current.measureBlock(240, 'call-1')
        })
        await nextFrame()
        expect(visit.scrollTo).not.toHaveBeenCalled()
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(1)
        expect(visit.result.current.atBottom).toBe(true)
    })

    it('comes in by its top when it is taller than the room, and once only', async () => {
        const visit = await openAtEnd()
        const content = contentWith(FOOTER) + 600
        await act(async () => {
            visit.result.current.onScroll(scrolledTo(content - VIEWPORT, content))
            visit.result.current.onContentHeight(content)
            visit.result.current.measureBlock(600, 'call-1')
        })
        await nextFrame()
        expect(visit.scrollToEnd).not.toHaveBeenCalled()
        const blockTop = content - FOOTER - BLUR_ABOVE_FOOTER - 600
        expect(visit.scrollTo).toHaveBeenCalledWith({ y: blockTop - (59 + FOLDED_HEADER_HEIGHT + spacing.sm), animated: true })

        await act(async () => {
            visit.result.current.measureBlock(640, 'call-1')
            visit.result.current.onContentHeight(content + 40)
        })
        await nextFrame()
        expect(visit.scrollTo).toHaveBeenCalledTimes(1)
        expect(visit.scrollToEnd).not.toHaveBeenCalled()
    })

    it('comes in by its top once it outgrows the room, after it fitted', async () => {
        const visit = await openAtEnd()
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 200)
            visit.result.current.measureBlock(200, 'call-1')
        })
        await nextFrame()
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(1)
        expect(visit.scrollTo).not.toHaveBeenCalled()

        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 600)
            visit.result.current.measureBlock(600, 'call-1')
        })
        await nextFrame()
        expect(visit.scrollTo).toHaveBeenCalledTimes(1)

        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 640)
            visit.result.current.measureBlock(640, 'call-1')
        })
        await nextFrame()
        expect(visit.scrollTo).toHaveBeenCalledTimes(1)
    })

    it('measures the room with the footer of the frame, once the composer has left', async () => {
        const visit = await openAtEnd()
        const roomWithComposer = VIEWPORT - (59 + FOLDED_HEADER_HEIGHT + spacing.sm) - FOOTER
        const height = roomWithComposer + 20
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + height)
            visit.result.current.measureBlock(height, 'call-1')
        })
        await visit.rerender({ footerHeight: 0 })
        await nextFrame()
        expect(visit.scrollTo).not.toHaveBeenCalled()
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(1)
    })
})

// The block the pane draws, measured where it stands in the thread.
function standingAt(visit: Awaited<ReturnType<typeof openAtEnd>>, place: { top: number }) {
    ;(visit.result.current.scroll as { current: unknown }).current = { scrollTo: visit.scrollTo, scrollToEnd: visit.scrollToEnd, getInnerViewRef: () => ({}) }
    ;(visit.result.current.blockRef as { current: unknown }).current = { measureLayout: (_content: unknown, done: (x: number, y: number) => void) => done(0, place.top) }
}

describe('a block taller than the room, measured where it stands', () => {
    const top = 59 + FOLDED_HEADER_HEIGHT + spacing.sm

    it('comes in by its top and is held there while the composer and the keyboard leave', async () => {
        const visit = await openAtEnd()
        const place = { top: 1400 }
        standingAt(visit, place)
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 600)
            visit.result.current.measureBlock(600, 'call-1')
        })
        await nextFrame()
        expect(visit.scrollTo).toHaveBeenLastCalledWith({ y: 1400 - top, animated: true })

        place.top = 1360
        await act(async () => visit.result.current.onContentHeight(contentWith(0) + 600))
        await nextFrame()
        expect(visit.scrollTo).toHaveBeenLastCalledWith({ y: 1360 - top, animated: true })
        expect(visit.scrollToEnd).not.toHaveBeenCalled()
    })

    it('is let go once the person scrolls', async () => {
        const visit = await openAtEnd()
        standingAt(visit, { top: 1400 })
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 600)
            visit.result.current.measureBlock(600, 'call-1')
        })
        await nextFrame()
        await act(async () => {
            visit.result.current.onDragStart()
            visit.result.current.onContentHeight(contentWith(0) + 600)
        })
        await nextFrame()
        expect(visit.scrollTo).toHaveBeenCalledTimes(1)
        expect(visit.scrollToEnd).not.toHaveBeenCalled()
    })

    it('is let go once the thread follows its end again', async () => {
        const visit = await openAtEnd()
        standingAt(visit, { top: 1400 })
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 600)
            visit.result.current.measureBlock(600, 'call-1')
        })
        await nextFrame()
        await act(async () => visit.result.current.followEnd())
        await act(async () => visit.result.current.onContentHeight(contentWith(FOOTER) + 700))
        await nextFrame()
        expect(visit.scrollTo).toHaveBeenCalledTimes(1)
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(2)
    })
})

describe('a thread shorter than the screen', () => {
    it('keeps no place above, so a reply that grows lifts what is above it', async () => {
        const visit = await openGeneral(FOOTER)
        await act(async () => visit.result.current.onContentHeight(VIEWPORT))
        expect(visit.result.current.overflows).toBe(false)
        await act(async () => visit.result.current.onContentHeight(VIEWPORT + 120))
        expect(visit.result.current.overflows).toBe(true)
    })
})

describe('a conversation that opens on a block waiting on an answer', () => {
    it('opens at its end without a moving scroll when the block fits', async () => {
        const visit = await openGeneral(FOOTER)
        await act(async () => {
            visit.result.current.onContentHeight(contentWith(FOOTER) + 240)
            visit.result.current.measureBlock(240, 'call-1')
        })
        await nextFrame()
        expect(visit.scrollToEnd).toHaveBeenCalledTimes(1)
        expect(visit.scrollToEnd).toHaveBeenCalledWith({ animated: false })
    })

    it('opens on the top of a block taller than the room without a moving scroll', async () => {
        const visit = await openGeneral(FOOTER)
        const content = contentWith(FOOTER) + 600
        await act(async () => {
            visit.result.current.measureBlock(600, 'call-1')
            visit.result.current.onContentHeight(content)
        })
        await nextFrame()
        const blockTop = content - FOOTER - BLUR_ABOVE_FOOTER - 600
        expect(visit.scrollTo).toHaveBeenCalledWith({ y: blockTop - (59 + FOLDED_HEADER_HEIGHT + spacing.sm), animated: false })
        expect(visit.scrollToEnd).not.toHaveBeenCalled()
    })
})
