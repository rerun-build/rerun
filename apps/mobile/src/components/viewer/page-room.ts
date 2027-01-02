import { useSafeAreaInsets } from 'react-native-safe-area-context'

// The viewer's close button, title and counter.
const HEADER_ROOM = 64

// What a page of the viewer leaves free around its content, whose header is drawn over every page.
export function usePageRoom() {
    const insets = useSafeAreaInsets()
    return { paddingTop: insets.top + HEADER_ROOM, paddingBottom: insets.bottom }
}
