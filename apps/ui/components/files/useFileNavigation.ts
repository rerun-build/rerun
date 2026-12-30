'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

type UseFileNavigationOptions<T> = {
    list: (path: string, showHidden: boolean) => Promise<T[]>
    initialPath?: string
    initialShowHidden?: boolean
    onDirectoryLoaded?: (path: string, entries: T[]) => void
}

export type FileNavigation<T> = {
    currentPath: string
    entries: T[]
    depth: number
    loading: boolean
    busy: boolean
    // The last listing asked for failed: `entries` is still the folder on screen before it, empty when none was.
    error: unknown
    retry: () => void
    showHidden: boolean
    navigate: (path: string) => void
    enter: (name: string) => void
    goUp: () => void
    goHome: () => void
    setShowHidden: (update: (previous: boolean) => boolean) => void
    reload: () => void
}

export function useFileNavigation<T>({ list, initialPath = '', initialShowHidden = false, onDirectoryLoaded }: UseFileNavigationOptions<T>): FileNavigation<T> {
    const [requestedPath, setRequestedPath] = useState(initialPath)
    const [directory, setDirectory] = useState<{ path: string; entries: T[] } | null>(null)
    const [pending, setPending] = useState(true)
    const [error, setError] = useState<unknown>(null)
    const [showHidden, setShowHidden] = useState(initialShowHidden)
    const requestRef = useRef(0)
    const loadedRef = useRef(onDirectoryLoaded)

    useEffect(() => {
        loadedRef.current = onDirectoryLoaded
    })

    const load = useCallback(async (path: string) => {
        const request = ++requestRef.current
        setPending(true)
        setError(null)
        let entries: T[]
        try {
            entries = await list(path, showHidden)
        } catch (err) {
            if (request !== requestRef.current) return
            setError(err)
            setPending(false)
            return
        }
        if (request !== requestRef.current) return
        setDirectory({ path, entries })
        setPending(false)
        loadedRef.current?.(path, entries)
    }, [list, showHidden])

    useEffect(() => {
        // Directory selection is synchronized with the engine filesystem here.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load(requestedPath)
    }, [requestedPath, load])

    // The displayed directory is the last one that finished listing, not the one that was just
    // clicked: the step animation then carries the real grid instead of sliding in a skeleton.
    const currentPath = directory?.path ?? requestedPath

    const retry = useCallback(() => void load(requestedPath), [load, requestedPath])

    // A folder that could not be opened is still the one requested: asking for it again reads it again.
    const navigate = useCallback((path: string) => (path === requestedPath && error ? retry() : setRequestedPath(path)), [requestedPath, error, retry])

    const enter = useCallback((name: string) => navigate(currentPath ? `${currentPath}/${name}` : name), [currentPath, navigate])

    const goUp = useCallback(() => {
        const parts = currentPath.split('/').filter(Boolean)
        parts.pop()
        navigate(parts.join('/'))
    }, [currentPath, navigate])

    const goHome = useCallback(() => navigate(''), [navigate])

    // Refreshing while a navigation is still in flight abandons it, so the requested path is pulled
    // back in line: otherwise the effect would never re-fire and that navigation would be lost.
    const reload = useCallback(() => {
        setRequestedPath(currentPath)
        void load(currentPath)
    }, [load, currentPath])

    return {
        currentPath,
        entries: directory?.entries ?? [],
        depth: currentPath.split('/').filter(Boolean).length,
        loading: directory === null && pending,
        busy: pending && directory !== null,
        error,
        retry,
        showHidden,
        navigate,
        enter,
        goUp,
        goHome,
        setShowHidden,
        reload,
    }
}
