// `history.replaceState` rather than `router.replace`: Next syncs it with `useSearchParams` without
// going back to the server, so no re-render of the dynamic page (the Suspense fallback flashing
// again) and no navigation that a server action response could overwrite.
export function clearSearchParams(...keys: string[]) {
    const url = new URL(window.location.href)
    if (!keys.some(key => url.searchParams.has(key))) return
    for (const key of keys) url.searchParams.delete(key)
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
}
