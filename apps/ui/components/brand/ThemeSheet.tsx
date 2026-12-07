'use client'

import type { Brand } from '@rerun/contracts'
import { usePathname } from 'next/navigation'

import { CONSOLE_HOME } from '@/ee/lib/organizations/console-routes'

export function themeSheetHref({ organizationId, appUrl, theme }: Brand): string | null {
    return organizationId && theme ? `${appUrl ?? ''}/api/brand/theme?o=${organizationId}&v=${theme.version}` : null
}

// The organization's full theme over every page of its clients, after `BrandStyle`. Never on the
// console: an agency whose theme breaks the app can always come back and fix it.
export function ThemeSheet({ brand }: { brand: Brand }) {
    const pathname = usePathname()
    const href = themeSheetHref(brand)
    if (!href || pathname.startsWith(CONSOLE_HOME)) return null
    return <link rel="stylesheet" href={href} />
}
