'use client'

import { cn } from '../cn'
import { XIcon } from '../icons'
import { useKitTranslations } from '../locale'
import { Logo } from '../logo'
import { Button } from '../primitives'

type AppInstallBannerProps = {
    href: string
    onInstall?: () => void
    onDismiss: () => void
    // The store opens beside the page instead of replacing it (the web app, where the person works).
    newTab?: boolean
    className?: string
}

// A row in the page's flow, above everything: it pushes the page down instead of covering it.
export function AppInstallBanner({ href, onInstall, onDismiss, newTab = false, className }: AppInstallBannerProps) {
    const t = useKitTranslations()
    return (
        <section aria-label={t('mobileApp.installBanner.region')} className={cn('flex items-center gap-3 border-b bg-background py-2.5 ps-1.5 pe-3', className)}>
            <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label={t('close')} className="text-muted-foreground">
                <XIcon />
            </Button>
            <Logo />
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-foreground">{t('mobileApp.installBanner.title')}</span>
                <span className="block truncate text-xs text-muted-foreground">{t('mobileApp.installBanner.line')}</span>
            </span>
            <Button asChild size="sm" className="rounded-full px-3.5">
                <a href={href} onClick={onInstall} {...(newTab && { target: '_blank', rel: 'noopener noreferrer' })}>
                    {t('mobileApp.installBanner.install')}
                </a>
            </Button>
        </section>
    )
}
