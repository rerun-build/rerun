'use client'

import { useTranslations } from 'next-intl'
import { type CSSProperties, useState } from 'react'
import { useClientValue } from '@rerun/ui/primitives'

import { AddressBar, DesktopBrowserDialog, IconAction } from '@/components/desktop-shell/browser/DesktopBrowserDialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipLabeled } from '@/components/ui/tooltip'
import type { PublishedAccess } from '@/lib/published/access'
import { ExternalLinkIcon, Maximize2Icon, PictureInPicture2Icon, RotateCwIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AccessIcon, useAccessCopy } from './access'

export type PublishedPageEmbedProps = {
    title: string
    // The link people share, shown in the address bar.
    url: string
    // What the frame loads: the page's host with the member's ticket (`openPublishedFrameAction`),
    // null while it is on its way.
    src: string | null
    // Where "Open in a new tab" leads: the member's round trip to the page (`openPublishedHref`).
    tabHref: string
    access: PublishedAccess
    // Asks for a fresh `src`: a ticket lasts a minute, and the page's cookie may have expired since.
    onReload: () => void
    // Keeps the page in view in Rerun's browser window while the conversation goes on (RER-1163).
    onKeepInView?: () => void
}

// The page keeps its own origin: scripts, its forms and its data calls run there, never in the app's.
const FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads'

// The frame is drawn once the page is hydrated: a frame from the server's HTML can finish loading
// before React listens, and its skeleton would never go. Every fresh ticket is a new `src`, which
// loads the frame again.
export function PageFrame({ src, title, className, style }: { src: string | null; title: string; className?: string; style?: CSSProperties }) {
    const hydrated = useClientValue(() => true, false)
    const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
    return (
        <div className={cn('relative overflow-hidden bg-white', className)} style={style}>
            {hydrated && src && <iframe key={src} src={src} title={title} sandbox={FRAME_SANDBOX} onLoad={() => setLoadedSrc(src)} className="absolute inset-0 size-full border-0" />}
            {(!src || loadedSrc !== src) && <Skeleton className="pointer-events-none absolute inset-0 rounded-none" />}
        </div>
    )
}

function OpenInTab({ href }: { href: string }) {
    const t = useTranslations('published.embed')
    return (
        <TooltipLabeled label={t('openInTab')}>
            <Button variant="ghost" size="icon-sm" aria-label={t('openInTab')} asChild className="shrink-0">
                <a href={href} target="_blank" rel="noopener noreferrer">
                    <ExternalLinkIcon />
                </a>
            </Button>
        </TooltipLabeled>
    )
}

// Grey on purpose: the window is not the one in focus, the chat is.
function WindowDots() {
    return (
        <span aria-hidden className="flex shrink-0 gap-1.5 px-1">
            {[0, 1, 2].map(dot => (
                <span key={dot} className="size-2.5 rounded-full bg-foreground/15" />
            ))}
        </span>
    )
}

function PageAddress({ url, access, className }: { url: string; access: PublishedAccess; className?: string }) {
    const accessCopy = useAccessCopy()
    return <AddressBar url={url} leading={<span role="img" aria-label={accessCopy.short(access)} className="flex shrink-0 text-muted-foreground"><AccessIcon access={access} className="size-3.5" /></span>} className={cn('h-7 min-w-0', className)} />
}

type BarProps = PublishedPageEmbedProps & { onFullScreen: () => void }

// One bar, the address in the middle, like Safari on a Mac.
function BrowserBar({ url, tabHref, access, onReload, onFullScreen, onKeepInView }: BarProps) {
    const t = useTranslations('published.embed')
    const windowT = useTranslations('desktopShell.window')
    return (
        <div className="flex h-11 items-center gap-2 border-b border-border bg-muted/40 px-2">
            <div className="flex flex-1 basis-0 items-center gap-1 max-sm:hidden">
                <WindowDots />
            </div>
            <PageAddress url={url} access={access} className="w-full max-w-sm flex-1 justify-center max-sm:justify-start" />
            <div className="flex flex-1 basis-0 items-center justify-end max-sm:flex-none">
                <IconAction label={t('reload')} icon={RotateCwIcon} onClick={onReload} />
                <OpenInTab href={tabHref} />
                {onKeepInView && <IconAction label={windowT('keepInView')} icon={PictureInPicture2Icon} onClick={onKeepInView} />}
                <IconAction label={t('fullScreen')} icon={Maximize2Icon} onClick={onFullScreen} />
            </div>
        </div>
    )
}

// A page a coworker shows in the chat, live and clickable in a small browser window, the way the
// person would see it in a tab of their own.
export function PublishedPageEmbed(props: PublishedPageEmbedProps) {
    const [fullScreen, setFullScreen] = useState(false)
    const openFullScreen = () => {
        setFullScreen(true)
        props.onReload()
    }
    return (
        <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <BrowserBar {...props} onFullScreen={openFullScreen} />
            <PageFrame src={props.src} title={props.title} className="h-[min(30rem,62dvh)]" />
            <DesktopBrowserDialog
                open={fullScreen}
                onOpenChange={setFullScreen}
                url={props.url}
                pageTitle={props.title}
                canGoBack={false}
                canGoForward={false}
                onBack={() => {}}
                onForward={() => {}}
                onReload={props.onReload}
                onCopyLink={() => void navigator.clipboard.writeText(props.url)}
                onOpenInBrowser={() => window.open(props.tabHref, '_blank', 'noopener,noreferrer')}
            >
                <PageFrame src={props.src} title={props.title} className="absolute inset-0" />
            </DesktopBrowserDialog>
        </div>
    )
}
