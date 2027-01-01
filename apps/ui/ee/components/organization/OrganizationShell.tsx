'use client'

import type { ReactNode } from 'react'

import { ConsoleRail, type ConsoleNav } from './frame/ConsoleRail'
import { PhoneBar } from './frame/PhoneMenu'

type OrganizationShellProps = ConsoleNav & {
    // Across the very top, above the rail.
    banner?: ReactNode
    // Above the page: what every page says of the organization's payment.
    notice?: ReactNode
    // Above the rail's groups, and at its foot.
    top?: ReactNode
    corner?: ReactNode
    // Right of the person.
    badge?: ReactNode
    children: ReactNode
}

// The console in the app's frame: the rail beside the page, and on a phone one bar over it.
export function OrganizationShell({ banner, notice, children, ...nav }: OrganizationShellProps) {
    return (
        <div className="flex h-dvh flex-col bg-background pt-[env(safe-area-inset-top)] text-foreground md:bg-shell-frame">
            {banner}
            <PhoneBar {...nav} />
            <div className="flex min-h-0 flex-1">
                <aside className="h-full w-60 shrink-0 overflow-hidden [--accent:var(--shell-hover)] max-md:hidden lg:w-72">
                    <ConsoleRail {...nav} />
                </aside>
                <div className="flex min-w-0 flex-1 md:pt-2 md:pe-2 md:pb-2">
                    <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background md:rounded-shell md:shadow-shell md:[--background:var(--shell-surface)] md:[--border:var(--shell-line)]">
                        {notice}
                        {children}
                    </main>
                </div>
            </div>
        </div>
    )
}
