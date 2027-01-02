import { useEffect } from 'react'

// The browser asks before a reload or a closed tab throws away what is not saved. It knows nothing of a
// dialog or a panel closing: the caller guards those.
export function useUnloadWarning(unsaved: boolean) {
    useEffect(() => {
        if (!unsaved) return
        const warn = (event: BeforeUnloadEvent) => event.preventDefault()
        window.addEventListener('beforeunload', warn)
        return () => window.removeEventListener('beforeunload', warn)
    }, [unsaved])
}
