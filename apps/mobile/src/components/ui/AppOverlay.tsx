import type { ReactNode } from 'react'
import { Modal, Platform, StyleSheet, View } from 'react-native'
import { FullWindowOverlay } from 'react-native-screens'

// Over every screen, sheets and modals included: iOS draws it in a window of its own; on Android a modal is
// a window of its own too, so only another one, opened after it, covers the viewer or a sheet left open.
export function AppOverlay({ children }: { children: ReactNode }) {
    const layer = <View style={StyleSheet.absoluteFill}>{children}</View>
    if (Platform.OS === 'ios') return <FullWindowOverlay>{layer}</FullWindowOverlay>
    return (
        <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>
            {layer}
        </Modal>
    )
}
