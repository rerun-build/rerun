import { raiseOf, useRaiseAtRest } from '@/lib/keyboard-height'

import { useAttachPanel } from './AttachPanelProvider'

// What covers the bottom of the conversation, the keyboard or the panel in its place, and how far the
// conversation stands raised over it once at rest.
export function usePaneRaise(bottomInset: number) {
    const panel = useAttachPanel()
    const keyboardRaise = useRaiseAtRest(bottomInset)
    return { covered: panel.covered, raise: panel.view ? Math.max(keyboardRaise, raiseOf(panel.base, bottomInset)) : keyboardRaise }
}
