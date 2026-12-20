'use client'

import type { SettingsPage, SettingsScope } from '@/lib/settings/panels'
import { SETTINGS_PARAM, settingsLinkValue, withSettingsParam } from '@/lib/settings/settings-link'
import { useSettingsStore } from '@/stores/settings.store'
import { useEffect, useRef } from 'react'

const currentParam = () => new URL(window.location.href).searchParams.get(SETTINGS_PARAM)

/**
 * Keeps the page of Settings in the address while they are open. Opening adds one entry to the
 * history, a change of page replaces it, so Back leaves the settings as "Back to app" does. Arriving on
 * such an address opens it (`usePanelLinks`).
 */
export function useSettingsUrl(open: boolean, page: SettingsPage | null, scope: SettingsScope) {
    // Whether the entry on screen is the one opening added: leaving then goes back over it.
    const pushed = useRef(false)

    useEffect(() => {
        const current = currentParam()
        if (open) {
            const value = settingsLinkValue(page, scope)
            if (current === value) return
            const href = withSettingsParam(window.location.href, value)
            if (current === null) {
                window.history.pushState(null, '', href)
                pushed.current = true
            } else window.history.replaceState(null, '', href)
            return
        }
        if (current === null) return
        if (pushed.current) window.history.back()
        else window.history.replaceState(null, '', withSettingsParam(window.location.href, null))
        pushed.current = false
    }, [open, page, scope])

    useEffect(() => {
        const onPop = () => {
            if (currentParam() !== null || !useSettingsStore.getState().open) return
            pushed.current = false
            useSettingsStore.getState().setOpen(false)
        }
        window.addEventListener('popstate', onPop)
        return () => window.removeEventListener('popstate', onPop)
    }, [])
}
