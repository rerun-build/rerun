'use client'

import { track } from '@rerun/analytics/client'
import { THEME_FONT_ROLES, type OrganizationTheme } from '@rerun/contracts'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { saveOrganizationThemeAction } from '@/ee/actions/organization.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import type { ThemeFontFiles } from '@/ee/services/organization-theme.service'
import { useErrorText } from '@/hooks/useErrorText'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { WriteGuardProvider } from '../frame/WriteGuard'
import { useConsoleChange } from '../useConsoleChange'
import { ThemeEditor } from './ThemeEditor'
import { changedSections } from './useThemeDraft'

function formOf(theme: OrganizationTheme, files: ThemeFontFiles): FormData {
    const form = new FormData()
    form.append('theme', JSON.stringify(theme))
    for (const role of THEME_FONT_ROLES) {
        const file = files[role]
        if (file) form.append(`font-${role}`, file)
    }
    return form
}

export function ThemeScreen({ saved: initial, fontCatalog }: { saved: OrganizationTheme; fontCatalog: readonly string[] }) {
    const router = useRouter()
    const { brand } = useConsole()
    const block = useWriteBlock('owner')
    const errorText = useErrorText()
    const [saved, setSaved] = useState(initial)
    const { submit } = useConsoleChange(async () => router.refresh())

    return (
        <WriteGuardProvider>
            <div className="flex h-dvh flex-col bg-background text-foreground">
                <ThemeEditor
                    brand={brand}
                    saved={saved}
                    block={block}
                    fontCatalog={fontCatalog}
                    onBack={() => router.push(CONSOLE_SECTIONS.brand!)}
                    onSave={async (theme, files) => {
                        const result = await submit(() => saveOrganizationThemeAction(formOf(theme, files)))
                        if (!result.ok) return { ok: false, error: errorText(result) }
                        track('brand_theme_saved', { sections_changed: changedSections(saved, theme) })
                        setSaved(result.theme)
                        return { ok: true }
                    }}
                />
            </div>
        </WriteGuardProvider>
    )
}
