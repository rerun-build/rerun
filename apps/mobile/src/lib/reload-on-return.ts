import { useFocusEffect } from 'expo-router'
import { useCallback, useRef } from 'react'

// Reads the screen again each time it comes back on top (a sheet closed over it, a tab chosen again), not
// on its first showing, which its own read covers.
export function useReloadOnReturn(reload: () => void) {
    const shown = useRef(false)
    useFocusEffect(
        useCallback(() => {
            if (shown.current) reload()
            shown.current = true
        }, [reload])
    )
}
