'use client'

import type { DesktopApp } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { NotchShell } from '@/components/desktop/NotchShell'
import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { ClipboardPasteIcon, FolderIcon, GlobeIcon, GraduationCapIcon, TerminalIcon, XIcon } from '@/lib/icons'

type DesktopNotchProps = {
    // False when the screen has a dock of its own: only what it cannot do stays here.
    launchers: boolean
    // The notch opened the agent's browser, so the same button closes it again.
    browsing: boolean
    // Why the notch cannot open the browser, when something else already holds it.
    browserLockedReason?: string
    disabled?: boolean
    takeoverReason?: string
    onOpenApp: (app: DesktopApp) => void
    onToggleBrowser: () => void
    onPaste: () => void
    // Records what the person does in the browser, for the coworker to do it again.
    onShowTask?: () => void
    onDone?: () => void
}

// Everything the app adds to an agent's screen, hung from the top edge of its dialog so nothing
// else covers the screen. Render it inside a positioned box, within the dialog it closes.
export function DesktopNotch({ launchers, browsing, browserLockedReason, disabled, takeoverReason, onOpenApp, onToggleBrowser, onPaste, onShowTask, onDone }: DesktopNotchProps) {
    const t = useTranslations('desktop.notch')
    const tTeach = useTranslations('desktop.teach')
    const browserLabel = browsing ? t('closeBrowser') : t('browser')

    return (
        <NotchShell>
            {takeoverReason && <p className="max-w-64 truncate px-1.5 text-xs font-medium">{takeoverReason}</p>}
            {launchers && (
                <>
                    <TooltipDisabledReason reason={browserLockedReason} side="bottom">
                        <TooltipLabeled label={browserLabel} side="bottom">
                            <Button aria-label={browserLabel} size="icon-sm" variant={browsing ? 'secondary' : 'ghost'} disabled={disabled || !!browserLockedReason} onClick={onToggleBrowser}>
                                <GlobeIcon className="size-4" />
                            </Button>
                        </TooltipLabeled>
                    </TooltipDisabledReason>
                    <TooltipLabeled label={t('files')} side="bottom">
                        <Button aria-label={t('files')} size="icon-sm" variant="ghost" disabled={disabled} onClick={() => onOpenApp('files')}>
                            <FolderIcon className="size-4" />
                        </Button>
                    </TooltipLabeled>
                    <TooltipLabeled label={t('terminal')} side="bottom">
                        <Button aria-label={t('terminal')} size="icon-sm" variant="ghost" disabled={disabled} onClick={() => onOpenApp('terminal')}>
                            <TerminalIcon className="size-4" />
                        </Button>
                    </TooltipLabeled>
                </>
            )}
            <TooltipLabeled label={t('paste')} side="bottom">
                <Button aria-label={t('paste')} size="icon-sm" variant="ghost" disabled={disabled} onClick={onPaste}>
                    <ClipboardPasteIcon className="size-4" />
                </Button>
            </TooltipLabeled>
            {onShowTask && (
                <Button size="sm" variant="ghost" disabled={disabled} onClick={onShowTask}>
                    <GraduationCapIcon className="size-4" />
                    {tTeach('showTask')}
                </Button>
            )}
            {onDone && (
                <Button size="sm" disabled={disabled} onClick={onDone}>
                    {t('done')}
                </Button>
            )}
            <DialogClose asChild>
                <Button aria-label={t('close')} size="icon-sm" variant="ghost">
                    <XIcon className="size-4" />
                </Button>
            </DialogClose>
        </NotchShell>
    )
}
