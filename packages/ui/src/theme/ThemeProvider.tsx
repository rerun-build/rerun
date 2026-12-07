'use client'

import { writeSharedCookie } from '@rerun/contracts/browser'
import { ThemeProvider as NextThemesProvider, useTheme } from 'next-themes'
import { useEffect } from 'react'

import { THEME_COOKIE, THEME_COOKIE_MAX_AGE, type ThemePreference } from './theme-cookie'

// next-themes keeps the preference in localStorage, which is not shared between rerun.build and
// app.rerun.build. It is copied into a parent-domain cookie: the other subdomain receives it as
// `defaultTheme` on its first visit, and the server can set the class from SSR.
function ThemeCookieSync() {
    const { theme } = useTheme()

    useEffect(() => {
        if (!theme) return
        writeSharedCookie(THEME_COOKIE, theme, THEME_COOKIE_MAX_AGE)
    }, [theme])

    return null
}

// Locally we work in dark: `system` would follow the OS theme, often light. `@rerun/ui` does not ship
// @types/node; Next inlines the literal at build time in each consuming app.
declare const process: { env: Record<string, string | undefined> }

const DEFAULT_THEME: ThemePreference = process.env.NODE_ENV === 'development' ? 'dark' : 'system'

export function ThemeProvider({
    defaultTheme = DEFAULT_THEME,
    children,
}: {
    defaultTheme?: ThemePreference
    children: React.ReactNode
}) {
    return (
        <NextThemesProvider attribute="class" defaultTheme={defaultTheme} enableSystem disableTransitionOnChange>
            <ThemeCookieSync />
            {children}
        </NextThemesProvider>
    )
}
