import { createContext, use } from 'react'
import type { ViewStyle } from 'react-native'

import { useTheme } from '@/theme/theme'

// How a table, a code block or a drawing is framed: `filled` in the muted surface of the answer's bubbles,
// `outlined` by one line when the answer is written straight on the page.
type BlockFrame = 'filled' | 'outlined'

export const BlockFrameContext = createContext<BlockFrame>('filled')

export function useBlockFrame(): { outer: ViewStyle; inner: ViewStyle } {
    const theme = useTheme()
    const inner = { borderCurve: 'continuous', backgroundColor: theme.background, overflow: 'hidden' } as const
    if (use(BlockFrameContext) === 'outlined') return { outer: { alignSelf: 'stretch' }, inner: { ...inner, borderRadius: 12, borderWidth: 1, borderColor: theme.border } }
    return { outer: { alignSelf: 'stretch', borderRadius: 20, borderCurve: 'continuous', backgroundColor: theme.muted, padding: 6 }, inner: { ...inner, borderRadius: 14 } }
}
