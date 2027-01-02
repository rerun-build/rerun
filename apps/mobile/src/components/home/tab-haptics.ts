import * as Haptics from '@/lib/haptics'

// The bar reports a press before it changes tab: the tab still focused then is the one already open.
export function tabHaptics({ navigation }: { navigation: { isFocused: () => boolean } }) {
    return {
        tabPress: ({ data }: { data: { isPrevented: boolean } }) => {
            if (!data.isPrevented && !navigation.isFocused()) Haptics.selectionAsync()
        },
    }
}
