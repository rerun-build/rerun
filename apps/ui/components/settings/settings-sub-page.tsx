'use client'

import { createContext, useContext, useEffect, useEffectEvent, type ComponentType, type ReactNode } from 'react'

// What a page of Settings tells its header. With `onBack`, a step inside the page (change
// the email, open a member, edit an alert) that the header names and goes back from. Without it, the
// page's own first screen, which only adds to the entry's header (actions, a sharper description).
export type SettingsSubPage = {
    key: string
    icon?: ComponentType<{ className?: string }> | ReactNode
    title?: string
    description?: string
    actions?: ReactNode
    onBack?: () => void
    // The way down to this step for a step reached from another step, from the page's first screen: each one goes back to it.
    trail?: { label: string; onClick: () => void }[]
}

// A step is named by its `title` even without `onBack`: the last step of a flow has no way back.
export function isSettingsStep(page: SettingsSubPage | null | undefined): page is SettingsSubPage {
    return !!page && (!!page.onBack || !!page.title)
}

const SettingsSubPageContext = createContext<(page: SettingsSubPage | null) => void>(() => {})

export const SettingsSubPageProvider = SettingsSubPageContext.Provider

export function useSettingsSubPage(page: SettingsSubPage | null) {
    const report = useContext(SettingsSubPageContext)
    const sync = useEffectEvent(() => report(page))
    const trailLabels = page?.trail?.map(crumb => crumb.label).join('\n')
    useEffect(() => sync(), [page?.key, page?.title, page?.description, trailLabels])
    useEffect(() => () => report(null), [report])
}
