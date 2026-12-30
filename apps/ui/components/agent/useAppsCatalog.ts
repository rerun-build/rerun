import { useCallback, useEffect, useRef, useState } from 'react'

import { useLoadMoreOnScroll } from '@/hooks/useLoadMoreOnScroll'
import { readFromHub } from '@/lib/reads/read-from-hub'
import type { ServiceSearchResult } from '@/lib/services/types'

// Matches the server's default: a full page back means there may be more.
const BROWSE_PAGE_SIZE = 60

/** The library under a coworker's own apps: browsed page by page, or searched once something is typed. */
export function useAppsCatalog(agentId: string) {
    const [query, setQuery] = useState('')
    const [debouncedQuery, setDebouncedQuery] = useState('')

    // Paginated browse accumulation (empty query). A ref tracks server rows fetched so
    // client-side dedup can't drift the offset, and a ref guard blocks the concurrent calls a
    // fast scroll or observer re-fire would otherwise make.
    const [browseServices, setBrowseServices] = useState<ServiceSearchResult[]>([])
    const [browseHasMore, setBrowseHasMore] = useState(true)
    const [browseLoading, setBrowseLoading] = useState(false)
    const [browseError, setBrowseError] = useState<unknown>(null)
    const browseOffsetRef = useRef(0)
    const browseLoadingRef = useRef(false)
    const sentinelRef = useRef<HTMLDivElement | null>(null)

    // Ranked search results (non-empty query) — bounded, flat, no infinite scroll.
    const [searchResults, setSearchResults] = useState<ServiceSearchResult[]>([])
    const [searching, setSearching] = useState(false)
    const [searchError, setSearchError] = useState<unknown>(null)
    const [searchAttempt, setSearchAttempt] = useState(0)

    const isSearchActive = query.trim().length > 0
    // True while a query is typed but its results aren't ready yet — covers both the debounce
    // window and the in-flight semantic search, so the skeleton shows immediately.
    const searchLoading = isSearchActive && (searching || query.trim() !== debouncedQuery.trim())

    // Semantic search embeds the query, so debounce keystrokes to avoid one call each.
    useEffect(() => {
        const id = setTimeout(() => setDebouncedQuery(query), 300)
        return () => clearTimeout(id)
    }, [query])

    const loadMoreBrowse = useCallback(async () => {
        if (browseLoadingRef.current || !browseHasMore) return
        browseLoadingRef.current = true
        setBrowseLoading(true)
        const offset = browseOffsetRef.current
        try {
            const page = await readFromHub('catalogPage', { limit: BROWSE_PAGE_SIZE, offset })
            browseOffsetRef.current = offset + page.length
            setBrowseServices(prev => {
                const seen = new Set(prev.map(s => s.slug))
                return [...prev, ...page.filter(s => !seen.has(s.slug))]
            })
            setBrowseHasMore(page.length === BROWSE_PAGE_SIZE)
            setBrowseError(null)
        } catch (err) {
            setBrowseError(err)
        } finally {
            setBrowseLoading(false)
            browseLoadingRef.current = false
        }
    }, [browseHasMore])

    const resetBrowse = useCallback(() => {
        browseOffsetRef.current = 0
        setBrowseServices([])
        setBrowseHasMore(true)
        setBrowseError(null)
    }, [])

    // Seed the first browse page once the caller has cleared it.
    useEffect(() => {
        if (isSearchActive || browseError) return
        if (browseServices.length === 0) void loadMoreBrowse()
    }, [isSearchActive, browseServices.length, browseError, loadMoreBrowse])

    const retryBrowse = () => {
        setBrowseError(null)
        void loadMoreBrowse()
    }

    // Run the ranked search when a query is active; annulable so a stale response can't clobber
    // a newer one.
    useEffect(() => {
        const q = debouncedQuery.trim()
        if (!q) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- a cleared search drops the results it had
            setSearchResults([])
            setSearchError(null)
            setSearching(false)
            return
        }
        let active = true
        setSearching(true)
        setSearchError(null)
        readFromHub('catalogSearch', agentId, q).then(
            results => {
                if (!active) return
                setSearchResults(results)
                setSearching(false)
            },
            (err: unknown) => {
                if (!active) return
                setSearchResults([])
                setSearchError(err)
                setSearching(false)
            },
        )
        return () => {
            active = false
        }
    }, [agentId, debouncedQuery, searchAttempt])

    const retrySearch = () => setSearchAttempt(attempt => attempt + 1)

    useLoadMoreOnScroll({ sentinelRef, enabled: !isSearchActive && browseHasMore && !browseError, loaded: browseServices.length, loadMore: loadMoreBrowse })

    return { query, setQuery, isSearchActive, searchLoading, searchResults, searchError, retrySearch, browseServices, browseHasMore, browseLoading, browseError, retryBrowse, resetBrowse, sentinelRef }
}
