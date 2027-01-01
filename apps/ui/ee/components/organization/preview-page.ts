'use client'

import type { Brand } from '@rerun/contracts'
import { useTheme } from 'next-themes'
import { useClientValue } from '@rerun/ui/primitives'

import type { PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { APP_URL } from '@/lib/app-url'

export const addressOf = ({ appUrl }: Brand) => new URL(appUrl ?? APP_URL).host

// The theme the page is read in, unknown on the server.
export function usePageTheme(): PreviewTheme | null {
    const { resolvedTheme } = useTheme()
    const mounted = useClientValue(() => true, false)
    if (!mounted) return null
    return resolvedTheme === 'dark' ? 'dark' : 'light'
}
