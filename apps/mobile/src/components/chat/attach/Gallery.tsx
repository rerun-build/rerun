import { requireNativeView } from 'expo'
import { Platform, View, type NativeSyntheticEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'

import { GALLERY_EMBEDDED, type GalleryItem } from '@/chat/attach-gallery'
import { useRowTouch } from '@/components/layout/SideShell'
import { useTheme } from '@/theme/theme'

import { RaisesOnTouch } from '../HorizontalScroll'

type NativeGalleryProps = ViewProps & { mode: 'strip' | 'grid'; limit: number; selected: string[]; scheme: 'light' | 'dark'; onPick: (event: NativeSyntheticEvent<{ items: GalleryItem[] }>) => void; onDone?: () => void }

const NativeGallery = GALLERY_EMBEDDED ? requireNativeView<NativeGalleryProps>('AttachGallery') : null

// Android's gallery opens on nothing picked, and grows from a strip to a grid as it stands. iOS's is
// another one each time, opened on what is already picked.
export const GALLERY_REOPENS_PICKED = Platform.OS === 'ios'

type GalleryProps = { mode: 'strip' | 'grid'; room: number; picked: GalleryItem[]; onPick: (picked: GalleryItem[]) => void; onDone: () => void; style: StyleProp<ViewStyle> }

// The system's own gallery: it hands over only the photos picked, whatever the access, and draws their numbers.
export function Gallery({ mode, room, picked, onPick, onDone, style }: GalleryProps) {
    const theme = useTheme()
    const rowTouch = useRowTouch()
    if (!NativeGallery) return null
    const gallery = (
        <View testID="attach-gallery" collapsable={false} style={style}>
            <NativeGallery key={GALLERY_REOPENS_PICKED ? `${mode}-${room}` : undefined} mode={mode} limit={room === Infinity ? 0 : room} selected={picked.map(item => item.id)} scheme={theme.scheme} onPick={event => onPick(event.nativeEvent.items)} onDone={onDone} style={{ flex: 1 }} />
        </View>
    )
    return rowTouch ? <RaisesOnTouch value={rowTouch}>{gallery}</RaisesOnTouch> : gallery
}
