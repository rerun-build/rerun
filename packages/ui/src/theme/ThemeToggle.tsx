'use client'

import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'

import { Monitor, Moon, Sun, type LucideIcon } from '../icons'
import { Segmented } from '../primitives/segmented'
import type { ThemePreference } from './theme-cookie'
import { useKitTranslations } from '../locale'

const OPTIONS: { value: ThemePreference; icon: LucideIcon }[] = [
    { value: 'system', icon: Monitor },
    { value: 'light', icon: Sun },
    { value: 'dark', icon: Moon },
]

export function ThemeToggle({ className }: { className?: string }) {
    const t = useKitTranslations()
    const { theme, setTheme } = useTheme()
    const [mounted, setMounted] = useState(false)

    // The resolved theme does not exist during SSR: no segment is active until the client has
    // hydrated, otherwise the first render picks one at random.
    useEffect(() => setMounted(true), [])

    return (
        <Segmented
            variant="floating"
            value={mounted ? ((theme ?? 'system') as ThemePreference) : null}
            onChange={setTheme}
            label={t('theme.label')}
            options={OPTIONS.map(({ value, icon }) => ({ value, icon, label: t(`theme.options.${value}`) }))}
            className={className}
        />
    )
}
