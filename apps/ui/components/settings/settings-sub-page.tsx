'use client'

import { createContext, useCallback, useContext, useEffect, useEffectEvent, type ComponentType, type ReactNode } from 'react'

// What a page of the Settings dialog tells its header. With `onBack`, a step inside the page (change
// the email, open a member, edit an alert) that the header names and goes back from. Without it, the
// page's own first screen, which only adds to the entry's header (actions, a sharper description).
export type SettingsSubPage = {
    key: string
    icon?: ComponentType<{ className?: string }> | ReactNode
    title?: string
    description?: string
    actions?: ReactNode
    onBack?: () => void
    backLabel?: string
}

const SettingsSubPageContext = createContext<(page: SettingsSubPage | null) => void>(() => {})

export const SettingsSubPageProvider = SettingsSubPageContext.Provider

export function useSettingsSubPage(page: SettingsSubPage | null) {
    const report = useContext(SettingsSubPageContext)
    const sync = useEffectEvent(() => report(page))
    useEffect(() => sync(), [page?.key, page?.title, page?.description])
    useEffect(() => () => report(null), [report])
}

// A page that holds others behind tabs hides its tabs while one of them is in a step.
export function SettingsSubPageRelay({ onStep, children }: { onStep: (inStep: boolean) => void; children: ReactNode }) {
    const report = useContext(SettingsSubPageContext)
    const relay = useCallback(
        (page: SettingsSubPage | null) => {
            onStep(!!page?.onBack)
            report(page)
        },
        [onStep, report]
    )
    return <SettingsSubPageContext.Provider value={relay}>{children}</SettingsSubPageContext.Provider>
}
