'use client'

import { THEME_VARIABLES, isThemeValue, themeWarnings, type OrganizationTheme, type ThemeFont, type ThemeFontRole, type ThemeMode, type ThemeWarning } from '@rerun/contracts'
import { useEffect, useMemo, useState } from 'react'

import type { ThemeFontFiles } from '@/ee/services/organization-theme.service'

export const THEME_MODES: readonly ThemeMode[] = ['light', 'dark']

export type ThemeDefaults = Record<ThemeMode, Record<string, string>>

// What the app wears without a theme, read from its own stylesheets. The root takes each mode in turn
// and is put back in the same task, before any paint: a few variables are only declared on `:root`
// and `.dark`, so an element of the other mode inside the page would read the page's.
function readDefaults(): ThemeDefaults {
    const root = document.documentElement
    const className = root.className
    const read = (mode: ThemeMode) => {
        root.classList.remove('light', 'dark')
        root.classList.add(mode)
        const style = getComputedStyle(root)
        return Object.fromEntries(THEME_VARIABLES.map(({ name }) => [name, style.getPropertyValue(`--${name}`).trim()]))
    }
    const defaults = { light: read('light'), dark: read('dark') }
    root.className = className
    return defaults
}

export function useThemeDraft(saved: OrganizationTheme) {
    const [draft, setDraft] = useState(saved)
    const [files, setFiles] = useState<ThemeFontFiles>({})
    const [defaults, setDefaults] = useState<ThemeDefaults | null>(null)

    useEffect(() => setDefaults(readDefaults()), [])

    const savedKey = JSON.stringify(saved)
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(saved)
        setFiles({})
    }

    const resolved = useMemo(() => {
        const side = (mode: ThemeMode) => ({ ...defaults?.[mode], ...draft[mode] }) as Record<string, string>
        return { light: side('light'), dark: side('dark') }
    }, [defaults, draft])

    const warnings = useMemo<Record<ThemeMode, ThemeWarning[]>>(() => ({ light: themeWarnings(resolved.light), dark: themeWarnings(resolved.dark) }), [resolved])

    const setValue = (mode: ThemeMode, name: string, value: string | null) =>
        setDraft(current => {
            const side = { ...current[mode] }
            if (value === null || value === defaults?.[mode][name]) delete side[name]
            else side[name] = value
            return { ...current, [mode]: side }
        })

    // A file of the agency's own is shown from the browser until the save copies it to Rerun's storage.
    const setFont = (role: ThemeFontRole, font: ThemeFont | null, file?: File) => {
        setFiles(current => {
            const next = { ...current }
            if (file) next[role] = file
            else delete next[role]
            return next
        })
        const shown: ThemeFont | null = font && file ? { ...font, faces: [{ url: URL.createObjectURL(file), weight: '100 900', style: 'normal' }] } : font
        setDraft(current => {
            const fonts = { ...current.fonts }
            if (shown) fonts[role] = shown
            else delete fonts[role]
            return { ...current, fonts }
        })
    }

    const invalid = THEME_MODES.flatMap(mode =>
        Object.entries(draft[mode])
            .filter(([name, value]) => value !== undefined && !isThemeValue(name, value))
            .map(([name]) => ({ mode, name })),
    )

    return {
        draft,
        files,
        defaults,
        resolved,
        warnings,
        dirty: JSON.stringify(draft) !== savedKey,
        invalid,
        isInvalid: (mode: ThemeMode, name: string) => invalid.some(entry => entry.mode === mode && entry.name === name),
        changed: (mode: ThemeMode, name: string) => draft[mode][name] !== undefined,
        setValue,
        setFont,
        setCss: (css: string) => setDraft(current => ({ ...current, css })),
        replace: setDraft,
        discard: () => {
            setDraft(saved)
            setFiles({})
        },
    }
}

export type ThemeDraftState = ReturnType<typeof useThemeDraft>
