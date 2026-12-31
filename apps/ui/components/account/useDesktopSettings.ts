'use client'

import { applyDesktopSettings } from '@/lib/desktop-shell/attention'
import { desktopShell } from '@/lib/desktop-shell/client'
import type { DesktopSettings } from '@rerun/contracts'
import { useEffect, useState } from 'react'

// The desktop app's own settings, kept by the app itself: null in a browser, and until the app answers.
export function useDesktopSettings() {
    const shell = desktopShell('settings')
    const [settings, setSettings] = useState<DesktopSettings | null>(null)

    useEffect(() => {
        void shell?.settings.get().then(setSettings)
    }, [shell])

    const change = async (patch: Partial<DesktopSettings>) => {
        if (!shell) return
        setSettings(current => (current ? { ...current, ...patch } : current))
        const next = await shell.settings.set(patch)
        setSettings(next)
        applyDesktopSettings(next)
    }

    return { shell, settings, setSettings, change }
}
