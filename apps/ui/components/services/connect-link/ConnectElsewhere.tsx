'use client'

import { Appear } from '@rerun/ui/motion'
import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { CopyIcon } from '@/lib/icons'

import { useCopySignInLink, type PendingLink } from './connect-link'

type ConnectElsewhereProps = {
    // Left out while the link is still being made.
    onCopyAgain?: (link: PendingLink) => void
    // Left out where the card around it already has a Cancel.
    onCancel?: () => void
    // The same wait was already on screen, drawn by the form that made the link.
    initial?: boolean
}

// The link is on its way to another browser: this shows until the sign-in comes back from there.
export function ConnectElsewhere({ onCopyAgain, onCancel, initial = true }: ConnectElsewhereProps) {
    const t = useTranslations('services.connectLink')
    const { copied, copyLink } = useCopySignInLink()

    return (
        <Appear preset="rise" initial={initial}>
            <div data-slot="connect-elsewhere" className="flex items-center gap-2 text-sm">
                <Spinner className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 text-pretty">{onCopyAgain ? t('open') : t('preparing')}</span>
                {onCancel && (
                    <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={onCancel}>
                        {t('cancel')}
                    </Button>
                )}
                <Button size="icon-sm" variant="ghost" aria-label={t('copy')} disabled={!onCopyAgain} onClick={() => onCopyAgain?.(copyLink())}>
                    {copied ? <GlassStatus size="xs" animated /> : <CopyIcon />}
                </Button>
            </div>
        </Appear>
    )
}
