import { useEffect, useState } from 'react'

import { FOLDED_HEADER_HEIGHT } from '../ChatHeader'
import { seenInThread } from './seen-in-thread'
import { useAgentScreen } from './useAgentScreen'

// Under the fade at the top of the thread a block is not really seen, even when it is on screen.
const SEEN_BAND = 24

type ScreenInThreadOptions = {
    agentId: string
    // The run works on the screen, or a takeover is asked on it.
    shown: boolean
    // A takeover keeps the screen in the thread even while it cannot be reached.
    takeover: boolean
    // Off screen, the conversation lets go of the live screen, as the web hides its thumbnail.
    focused: boolean
    // What the thread leaves above and below the part of it the person sees.
    raisedAtRest: number
    topInset: number
    footerHeight: number
}

/**
 * The coworker's live screen, drawn in the thread while a run works on it: where it sits, whether
 * enough of it is in view, and the floating copy that stands in for it once it is scrolled away.
 */
export function useScreenInThread({ agentId, shown, takeover, focused, raisedAtRest, topInset, footerHeight }: ScreenInThreadOptions) {
    const screen = useAgentScreen(agentId, shown && focused)
    const unavailable = screen.status === 'error' || screen.status === 'disconnected'
    const inThread = shown && (!unavailable || takeover)
    const [scrollTop, setScrollTop] = useState(0)
    const [viewport, setViewport] = useState(0)
    const [threadTop, setThreadTop] = useState(0)
    const [box, setBox] = useState<{ y: number; height: number } | null>(null)
    const visibleTop = scrollTop + raisedAtRest + topInset + FOLDED_HEADER_HEIGHT + SEEN_BAND
    const visibleBottom = scrollTop + viewport - footerHeight
    const seen = !box || seenInThread({ top: threadTop + box.y, bottom: threadTop + box.y + box.height }, { top: visibleTop, bottom: visibleBottom })
    const floating = inThread && screen.status === 'live' && !seen && focused
    const { mirror } = screen
    useEffect(() => mirror(floating), [mirror, floating])

    return {
        screen,
        inThread,
        floating,
        // Only while the screen is in the thread: every scroll event would otherwise draw the pane again.
        onScroll: (offsetY: number, viewportHeight: number) => {
            if (!inThread) return
            setScrollTop(offsetY)
            setViewport(viewportHeight)
        },
        onViewport: setViewport,
        onThreadTop: setThreadTop,
        onBox: setBox,
    }
}
