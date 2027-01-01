'use client'

import { Logo } from '@rerun/ui/logo'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { XIcon } from '@/lib/icons'

// `leading`: the way out or back. `children`: the steps, centered from `sm`.
export function StartHeader({ leading, children }: { leading: ReactNode; children?: ReactNode }) {
    const t = useTranslations('organization.start')
    return (
        <header className="shrink-0 border-b border-border pt-[env(safe-area-inset-top)]">
            <div className="flex h-14 items-center gap-3 px-3 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:px-5">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    {leading}
                    <Logo aria-hidden className="size-6 shrink-0" />
                    <p className="min-w-0 truncate text-sm font-medium">{t('title')}</p>
                </div>
                {children}
            </div>
        </header>
    )
}

export function CloseLink({ href, onClick }: { href: string; onClick?: () => void }) {
    const t = useTranslations('organization.start')
    return (
        <Button variant="ghost" size="icon" asChild>
            <Link href={href} aria-label={t('close')} onClick={onClick}>
                <XIcon />
            </Link>
        </Button>
    )
}
