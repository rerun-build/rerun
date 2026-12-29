import { useState, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { LongPressMenu } from '@/components/ui/NativeMenu'

// A row of a list with a long-press menu. The native menu takes the size of what it holds: the row is
// given the width of its place, so a long title is cut at the edge of the list.
export function RowLongPress({ label, onPress, items, children }: { label: string; onPress: () => void; items: ReactNode; children: ReactElement }) {
    const [width, setWidth] = useState(0)
    return (
        <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
            {width > 0 && (
                <LongPressMenu label={label} onPress={onPress} items={items}>
                    <View style={{ width }}>{children}</View>
                </LongPressMenu>
            )}
        </View>
    )
}
