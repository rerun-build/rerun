'use client'

import { isDesktopShell } from '@/lib/desktop-shell/client'
import { DESKTOP_APP_COOKIE, DESKTOP_SHELL_APP_NAMES, desktopOpenLinkOf, isDesktopShellChannel } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import { useEffect } from 'react'
import { toast } from 'sonner'

import { desktopOpenTargetOf } from './desktop-open-target'

const ASKED_KEY = 'rerun:open-in-desktop-asked'

function desktopChannel() {
    const value = document.cookie.match(new RegExp(`(?:^|; )${DESKTOP_APP_COOKIE}=([^;]*)`))?.[1]
    return isDesktopShellChannel(value) ? value : null
}

// A browser that signed a desktop app in offers, once per tab, to open the page in the app: the
// link of an email lands in the browser, the work happens in the app.
export function OpenInDesktopPrompt() {
    const t = useTranslations('desktopShell.openInApp')
    const pathname = usePathname()

    useEffect(() => {
        if (isDesktopShell()) return
        const path = desktopOpenTargetOf(location.pathname, location.search)
        if (!path) return
        const channel = desktopChannel()
        if (!channel) return
        try {
            if (sessionStorage.getItem(ASKED_KEY)) return
            sessionStorage.setItem(ASKED_KEY, '1')
        } catch {
            return
        }
        const link = desktopOpenLinkOf(channel, path)
        toast(t('title', { app: DESKTOP_SHELL_APP_NAMES[channel] }), { duration: 10_000, action: { label: t('open'), onClick: () => window.location.assign(link) } })
    }, [pathname, t])

    return null
}
