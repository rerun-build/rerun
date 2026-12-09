'use client'

import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { ArrowLeftIcon, ArrowRightIcon, CopyIcon, ExternalLinkIcon, GlobeIcon, LockIcon, RotateCwIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

export type DesktopBrowserDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    url: string
    // What the page itself tells the shell once loaded.
    pageTitle?: string
    favicon?: string
    loading?: boolean
    canGoBack: boolean
    canGoForward: boolean
    onBack: () => void
    onForward: () => void
    onReload: () => void
    onCopyLink: () => void
    onOpenInBrowser: () => void
    // The shell lays the page itself over this box: nothing of the web app can be drawn above it, so
    // the bar keeps every control outside it and opens no menu over it.
    children: ReactNode
}

function splitUrl(url: string): { host: string; rest: string; secure: boolean } {
    try {
        const parsed = new URL(url)
        const rest = `${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}`
        return { host: parsed.host.replace(/^www\./, ''), rest, secure: parsed.protocol === 'https:' }
    } catch {
        return { host: url, rest: '', secure: false }
    }
}

// A link opened in Rerun: a full-screen viewer like the Knowledge base, a browser bar for a header.
// The history on the left, the address in the middle, the way out on the right.
export function DesktopBrowserDialog(props: DesktopBrowserDialogProps) {
    const t = useTranslations('desktopShell.browser')
    const { host } = splitUrl(props.url)
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <PanelDialogContent showCloseButton={false} className="sm:h-[92dvh] sm:max-w-[min(100rem,95vw)]">
                <DialogTitle className="sr-only">{props.pageTitle ?? host}</DialogTitle>
                <DialogDescription className="sr-only">{props.url}</DialogDescription>
                <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-2">
                    <div className="flex flex-1 basis-0 items-center">
                        <IconAction label={t('back')} icon={ArrowLeftIcon} onClick={props.onBack} disabled={!props.canGoBack} />
                        <IconAction label={t('forward')} icon={ArrowRightIcon} onClick={props.onForward} disabled={!props.canGoForward} />
                        <IconAction label={t('reload')} icon={RotateCwIcon} onClick={props.onReload} />
                    </div>
                    <AddressBar url={props.url} favicon={props.favicon} className="w-full max-w-2xl min-w-0" />
                    <div className="flex flex-1 basis-0 items-center justify-end gap-1">
                        <IconAction label={t('copyLink')} icon={CopyIcon} onClick={props.onCopyLink} className="max-sm:hidden" />
                        <TooltipLabeled label={t('openInBrowser')}>
                            <Button variant="outline" size="sm" onClick={props.onOpenInBrowser} aria-label={t('openInBrowser')} className="shrink-0">
                                <ExternalLinkIcon data-icon="inline-start" />
                                <span className="max-lg:hidden">{t('openInBrowser')}</span>
                            </Button>
                        </TooltipLabeled>
                        <TooltipLabeled label={t('close')}>
                            <DialogClose asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={t('close')} className="shrink-0">
                                    <XIcon />
                                </Button>
                            </DialogClose>
                        </TooltipLabeled>
                    </div>
                </div>
                <div className="relative h-0.5 shrink-0 overflow-hidden">{props.loading && <div className="progress-indeterminate absolute inset-y-0 w-2/5 bg-brand" />}</div>
                <div className="relative min-h-0 flex-1 overflow-hidden bg-white">{props.children}</div>
            </PanelDialogContent>
        </Dialog>
    )
}

// `leading` stands in for the padlock: a page of Rerun shows who may open it instead.
export function AddressBar({ url, favicon, leading, className }: { url: string; favicon?: string; leading?: ReactNode; className?: string }) {
    const t = useTranslations('desktopShell.browser')
    const { host, rest, secure } = splitUrl(url)
    const Glyph = secure ? LockIcon : GlobeIcon
    return (
        <TooltipLabeled label={url}>
            <div className={cn('flex h-8 items-center gap-2 rounded-full bg-muted/70 px-3 text-[0.8rem]', className)}>
                {favicon && (
                    <img src={favicon} alt="" className="size-4 shrink-0 rounded-sm" />
                )}
                {leading ?? <Glyph aria-label={secure ? t('secure') : t('notSecure')} className={cn('size-3.5 shrink-0', secure ? 'text-muted-foreground' : 'text-warning')} />}
                <span className="flex min-w-0 items-baseline overflow-hidden">
                    <span className="min-w-0 truncate font-medium text-foreground">{host}</span>
                    <span className="min-w-0 shrink-[999] truncate text-muted-foreground">{rest}</span>
                </span>
            </div>
        </TooltipLabeled>
    )
}

export function IconAction({ label, icon: Glyph, onClick, disabled, className }: { label: string; icon: typeof GlobeIcon; onClick: () => void; disabled?: boolean; className?: string }) {
    return (
        <TooltipLabeled label={label}>
            <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} disabled={disabled} className={cn('shrink-0', className)}>
                <Glyph />
            </Button>
        </TooltipLabeled>
    )
}
