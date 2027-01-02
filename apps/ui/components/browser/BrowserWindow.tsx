'use client'

import { siteOf } from '@rerun/contracts'
import { EmptyState } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { type ReactNode, useState } from 'react'

import { AddressBar, IconAction } from '@/components/desktop-shell/browser/DesktopBrowserDialog'
import { AccessIcon } from '@/components/published/access'
import { PageFrame } from '@/components/published/PublishedPageEmbed'
import { Button } from '@/components/ui/button'
import type { PublishedAccess } from '@/lib/published/access'
import { ArrowLeftIcon, ArrowRightIcon, ExternalLinkIcon, GlobeIcon, Maximize2Icon, Minimize2Icon, RotateCwIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { FloatingWindow } from './FloatingWindow'

type BrowserPage = {
    id: string
    url: string
    title: string
    // What the frame loads: a published page with the member's ticket, or the link itself.
    src: string | null
    // A page published by the workspace shows who may open it in place of the padlock.
    access?: PublishedAccess
    // The site forbids being shown inside another app (X-Frame-Options, frame-ancestors).
    blocked?: boolean
    // The coworker changed it since it was opened.
    updated?: boolean
}

type BrowserWindowProps = {
    page: BrowserPage
    canGoBack: boolean
    canGoForward: boolean
    onBack: () => void
    onForward: () => void
    onReload: () => void
    onOpenInBrowser: () => void
    onClose: () => void
    // One window per link, piled on one another: the one clicked comes to the front.
    onFocus?: () => void
    // Kept by the caller: opening the same page again unfolds it.
    minimized: boolean
    onMinimizedChange: (minimized: boolean) => void
    zIndex?: number
    initialOffset?: { x: number; y: number }
    // Bumped by the reload button: the frame of a link keeps its `src`, so it is drawn again.
    reloadKey?: number
    // Drawn in place of the frame: the box the desktop app lays its own page over.
    children?: ReactNode
}

const SIZES = { small: 440, large: 680 } as const

// Rerun's browser: a page or a link in a floating window. Minimized, the page stays loaded under the pill.
export function BrowserWindow(props: BrowserWindowProps) {
    const t = useTranslations('desktopShell.window')
    const browserT = useTranslations('desktopShell.browser')
    const [size, setSize] = useState<keyof typeof SIZES>('small')
    const { page } = props
    const leading = page.access ? (
        <span className="flex shrink-0 text-muted-foreground">
            <AccessIcon access={page.access} className="size-3.5" />
        </span>
    ) : undefined

    return (
        <FloatingWindow
            title={page.title}
            icon={leading ?? <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />}
            onClose={props.onClose}
            onFocus={props.onFocus}
            minimized={props.minimized}
            onMinimizedChange={props.onMinimizedChange}
            zIndex={props.zIndex}
            initialOffset={props.initialOffset}
            width={`min(${SIZES[size]}px, 100%)`}
            bar={
                <>
                    <IconAction label={browserT('back')} icon={ArrowLeftIcon} onClick={props.onBack} disabled={!props.canGoBack} className="@max-sm:hidden" />
                    <IconAction label={browserT('forward')} icon={ArrowRightIcon} onClick={props.onForward} disabled={!props.canGoForward} className="@max-sm:hidden" />
                    <IconAction label={browserT('reload')} icon={RotateCwIcon} onClick={props.onReload} />
                    <AddressBar url={page.url} leading={leading} className="mx-1 h-7 min-w-0 flex-1" />
                    {page.updated && <span className="shrink-0 px-1 text-xs whitespace-nowrap text-muted-foreground @max-sm:hidden">{t('updated')}</span>}
                    <IconAction label={browserT('openInBrowser')} icon={ExternalLinkIcon} onClick={props.onOpenInBrowser} />
                    <IconAction label={size === 'small' ? t('enlarge') : t('shrink')} icon={size === 'small' ? Maximize2Icon : Minimize2Icon} onClick={() => setSize(size === 'small' ? 'large' : 'small')} className="@max-sm:hidden" />
                </>
            }
        >
            {({ moving, hidden }) =>
                page.blocked ? (
                    <BlockedPage url={page.url} onOpenInBrowser={props.onOpenInBrowser} height={frameHeight(size)} className={cn(hidden && 'hidden')} />
                ) : props.children ? (
                    <div className={cn('relative shrink-0', hidden && 'hidden')} style={{ height: frameHeight(size) }}>
                        {props.children}
                    </div>
                ) : (
                    <PageFrame key={props.reloadKey} src={page.src} title={page.title} className={cn('shrink-0', moving && 'pointer-events-none', hidden && 'hidden')} style={{ height: frameHeight(size) }} />
                )
            }
        </FloatingWindow>
    )
}

function frameHeight(size: keyof typeof SIZES): string {
    return `min(${Math.round(SIZES[size] * 0.68)}px, 50dvh)`
}

// A site that refuses to be framed is said once, plainly, with the way out.
function BlockedPage({ url, onOpenInBrowser, height, className }: { url: string; onOpenInBrowser: () => void; height: string; className?: string }) {
    const t = useTranslations('desktopShell.window')
    const browserT = useTranslations('desktopShell.browser')
    const host = siteOf(url) ?? url
    return (
        <div className={cn('flex shrink-0 items-center justify-center bg-muted/30 p-4', className)} style={{ height }}>
            <EmptyState
                icon={GlobeIcon}
                title={t('blockedTitle', { host })}
                description={t('blockedHint')}
                action={
                    <Button size="sm" onClick={onOpenInBrowser}>
                        <ExternalLinkIcon data-icon="inline-start" />
                        {browserT('openInBrowser')}
                    </Button>
                }
            />
        </div>
    )
}
