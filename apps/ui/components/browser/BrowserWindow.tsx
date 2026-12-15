'use client'

import { siteOf } from '@rerun/contracts'
import { EmptyState } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { AddressBar, IconAction } from '@/components/desktop-shell/browser/DesktopBrowserDialog'
import { AccessIcon } from '@/components/published/access'
import { PageFrame } from '@/components/published/PublishedPageEmbed'
import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import type { PublishedAccess } from '@/lib/published/access'
import { ArrowLeftIcon, ArrowRightIcon, ChevronUpIcon, ExternalLinkIcon, GlobeIcon, GripVerticalIcon, Maximize2Icon, Minimize2Icon, MinusIcon, RotateCwIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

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
// What stays in the viewport of a window dragged away: a piece of its bar wide enough to grab back.
const GRAB_MARGIN = 80
const BAR_HEIGHT = 44

type Offset = { x: number; y: number }

// Rerun's browser: a window over the app that keeps a link in view while the person goes on
// writing to the coworker. Its bar moves it; the page under it stays clickable. The frame lets the
// pointer through while the window moves, or the page would catch the drag. Minimized, the page stays
// loaded under the pill, so it comes back as it was left.
export function BrowserWindow(props: BrowserWindowProps) {
    const t = useTranslations('desktopShell.window')
    const browserT = useTranslations('desktopShell.browser')
    const [offset, setOffset] = useState<Offset>(props.initialOffset ?? { x: 0, y: 0 })
    const [dragging, setDragging] = useState(false)
    const [size, setSize] = useState<keyof typeof SIZES>('small')
    const start = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null)
    const section = useRef<HTMLElement>(null)
    const { page, minimized } = props

    // `current` is the offset the window is drawn with now: without it, its place in the host.
    const clamp = useCallback((next: Offset, current: Offset): Offset => {
        const element = section.current
        if (!element) return next
        const rect = element.getBoundingClientRect()
        const baseX = rect.left - current.x
        const baseY = rect.top - current.y
        const x = Math.min(Math.max(next.x, GRAB_MARGIN - rect.width - baseX), window.innerWidth - GRAB_MARGIN - baseX)
        const y = Math.min(Math.max(next.y, -baseY), window.innerHeight - BAR_HEIGHT - baseY)
        return { x, y }
    }, [])

    useEffect(() => {
        const keepInView = () => setOffset(current => {
            const next = clamp(current, current)
            return next.x === current.x && next.y === current.y ? current : next
        })
        keepInView()
        window.addEventListener('resize', keepInView)
        return () => window.removeEventListener('resize', keepInView)
    }, [clamp, size, minimized])

    const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
        props.onFocus?.()
        if ((event.target as HTMLElement).closest('button, a, [role="tab"]')) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, y: event.clientY, offsetX: offset.x, offsetY: offset.y }
        setDragging(true)
    }
    const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
        if (!start.current) return
        setOffset(clamp({ x: start.current.offsetX + event.clientX - start.current.x, y: start.current.offsetY + event.clientY - start.current.y }, offset))
    }
    const onPointerUp = () => {
        start.current = null
        setDragging(false)
    }
    const dragHandlers = { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp }
    const grabCursor = dragging ? 'cursor-grabbing' : 'cursor-grab'
    const leading = page.access ? (
        <span className="flex shrink-0 text-muted-foreground">
            <AccessIcon access={page.access} className="size-3.5" />
        </span>
    ) : undefined

    // Kept mounted while minimized, only hidden.
    const hidden = minimized && 'hidden'

    return (
        <section
            ref={section}
            aria-label={page.title}
            onPointerDownCapture={minimized ? undefined : props.onFocus}
            {...(minimized ? dragHandlers : {})}
            style={{ translate: `${offset.x}px ${offset.y}px`, zIndex: props.zIndex, width: minimized ? undefined : `min(${SIZES[size]}px, 100%)` }}
            className={cn(
                'max-w-full border border-border bg-background shadow-xl',
                minimized ? cn('flex h-10 w-fit items-center gap-1 rounded-full ps-1 pe-1 touch-none select-none', grabCursor) : '@container flex flex-col overflow-hidden rounded-xl',
            )}
        >
            {minimized ? (
                <>
                    <Grip />
                    <span className="flex min-w-0 items-center gap-1.5 text-[0.8rem]">
                        {leading ?? <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                        <span className="max-w-48 truncate">{page.title}</span>
                    </span>
                    <IconAction label={t('restore')} icon={ChevronUpIcon} onClick={() => props.onMinimizedChange(false)} />
                    <IconAction label={browserT('close')} icon={XIcon} onClick={props.onClose} />
                </>
            ) : (
                <div {...dragHandlers} className={cn('flex h-11 shrink-0 touch-none items-center gap-0.5 border-b border-border px-1 select-none', grabCursor)}>
                    <Grip />
                    <IconAction label={browserT('back')} icon={ArrowLeftIcon} onClick={props.onBack} disabled={!props.canGoBack} className="@max-sm:hidden" />
                    <IconAction label={browserT('forward')} icon={ArrowRightIcon} onClick={props.onForward} disabled={!props.canGoForward} className="@max-sm:hidden" />
                    <IconAction label={browserT('reload')} icon={RotateCwIcon} onClick={props.onReload} />
                    <AddressBar url={page.url} leading={leading} className="mx-1 h-7 min-w-0 flex-1" />
                    {page.updated && <span className="shrink-0 px-1 text-xs whitespace-nowrap text-muted-foreground @max-sm:hidden">{t('updated')}</span>}
                    <IconAction label={browserT('openInBrowser')} icon={ExternalLinkIcon} onClick={props.onOpenInBrowser} />
                    <IconAction label={size === 'small' ? t('enlarge') : t('shrink')} icon={size === 'small' ? Maximize2Icon : Minimize2Icon} onClick={() => setSize(size === 'small' ? 'large' : 'small')} className="@max-sm:hidden" />
                    <IconAction label={t('minimize')} icon={MinusIcon} onClick={() => props.onMinimizedChange(true)} />
                    <IconAction label={browserT('close')} icon={XIcon} onClick={props.onClose} />
                </div>
            )}
            {page.blocked ? (
                <BlockedPage url={page.url} onOpenInBrowser={props.onOpenInBrowser} height={frameHeight(size)} className={cn(hidden)} />
            ) : props.children ? (
                <div className={cn('relative shrink-0', hidden)} style={{ height: frameHeight(size) }}>
                    {props.children}
                </div>
            ) : (
                <PageFrame key={props.reloadKey} src={page.src} title={page.title} className={cn('shrink-0', dragging && 'pointer-events-none', hidden)} style={{ height: frameHeight(size) }} />
            )}
        </section>
    )
}

function frameHeight(size: keyof typeof SIZES): string {
    return `min(${Math.round(SIZES[size] * 0.68)}px, 50dvh)`
}

function Grip() {
    const t = useTranslations('desktopShell.window')
    return (
        <TooltipLabeled label={t('move')}>
            <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
                <GripVerticalIcon className="size-3.5" />
            </span>
        </TooltipLabeled>
    )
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
