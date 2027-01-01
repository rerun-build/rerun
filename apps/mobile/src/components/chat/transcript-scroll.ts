import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native'

import type { usePullForNewThread } from './pull-new-thread/usePullForNewThread'
import type { useScreenInThread } from './screen/useScreenInThread'
import type { useReadAbove } from './useReadAbove'
import type { useThreadScroll } from './useThreadScroll'

type TranscriptScrollParts = {
    thread: ReturnType<typeof useThreadScroll>
    header: { onScroll: (offsetY: number) => void }
    above: ReturnType<typeof useReadAbove>
    liveScreen: ReturnType<typeof useScreenInThread>
    newThread: ReturnType<typeof usePullForNewThread>
    // The turns above are measured only once the transcript is drawn and no older page is on its way.
    readsAbove: boolean
    onContentSize: () => void
}

// How far the thread is scrolled past its last message: below zero, how far it still is from it.
const pastEnd = ({ contentSize, contentOffset, layoutMeasurement }: NativeScrollEvent) => contentOffset.y + layoutMeasurement.height - contentSize.height

// The handlers of the transcript's ScrollView: each event goes to the position of the thread, to the
// fold of the header, to the reading of the turns above it, to the coworker's live screen and to the
// pull that opens a new conversation.
export function transcriptScrollProps({ thread, header, above, liveScreen, newThread, readsAbove, onContentSize }: TranscriptScrollParts) {
    return {
        onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
            thread.onScroll(nativeEvent)
            newThread.scroll.onScroll(pastEnd(nativeEvent))
            const { contentOffset, layoutMeasurement } = nativeEvent
            header.onScroll(contentOffset.y)
            // A screen from the top of what is drawn, the stretch before it comes in above.
            // Past what the phone holds, the turns before it are read from the hub, then drawn the same way.
            above.onScroll(contentOffset.y, nativeEvent.contentSize.height, layoutMeasurement.height)
            liveScreen.onScroll(contentOffset.y, layoutMeasurement.height)
        },
        onScrollBeginDrag: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
            above.onDragStart()
            thread.onDragStart()
            newThread.scroll.onDragStart(pastEnd(nativeEvent))
        },
        onScrollEndDrag: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
            thread.onDragEnd(nativeEvent.velocity?.y)
            newThread.scroll.onDragEnd(pastEnd(nativeEvent))
        },
        // Android drops the scroll events that come too close together, the last one at the end included:
        // the end of a fling says where the thread stopped.
        onMomentumScrollEnd: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
            thread.onMomentumEnd()
            newThread.scroll.onScroll(pastEnd(nativeEvent))
        },
        onLayout: (event: LayoutChangeEvent) => {
            above.onViewport(event.nativeEvent.layout.height)
            thread.onViewport(event.nativeEvent.layout.height)
            liveScreen.onViewport(event.nativeEvent.layout.height)
        },
        onContentSizeChange: (_width: number, height: number) => {
            onContentSize()
            thread.onContentHeight(height)
            if (readsAbove) above.onContentHeight(height)
        },
    }
}
