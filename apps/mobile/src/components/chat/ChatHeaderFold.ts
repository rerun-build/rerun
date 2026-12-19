import { useEffect, useState } from 'react'

// The face folds past this much scrolled from the top, and opens again only back within UNFOLD_WITHIN:
// between the two, a small scroll never makes it flicker.
const FOLD_PAST = 56
const UNFOLD_WITHIN = 16

export function foldedAt(folded: boolean, offsetY: number): boolean {
    return folded ? offsetY > UNFOLD_WITHIN : offsetY > FOLD_PAST
}

// Whether the header is folded, as an iOS large title: unfolded at the top of the conversation, folded
// once it scrolls down or the keyboard comes up. `onFold` hears it, for a header drawn above the pane.
export function useChatHeaderFold(keyboardUp: boolean, onFold?: (folded: boolean) => void) {
    const [scrolledDown, setScrolledDown] = useState(false)
    const onScroll = (offsetY: number) => setScrolledDown(current => foldedAt(current, offsetY))
    const folded = scrolledDown || keyboardUp
    useEffect(() => onFold?.(folded), [onFold, folded])
    return { folded, onScroll }
}
