'use client'

import { SCREEN_GRANT_LASTING, type ScreenGrantDuration } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu'

import { AllowSplitButton } from './AllowSplitButton'

type ScreenAccessActionsProps = {
    // The app as people name it: a longer yes keeps every window of it (RER-1540).
    app: string
    disabled: boolean
    // The computer only works while someone is in a chat: a lasting yes still covers the chats, not the routines.
    routinesOff?: boolean
    onDeny: () => void
    onAllow: (duration: ScreenGrantDuration) => void
}

// Deny, then "Allow once" in one click, the longer yes behind its arrow (RER-1098).
export function ScreenAccessActions({ app, disabled, routinesOff, onDeny, onAllow }: ScreenAccessActionsProps) {
    const t = useTranslations('chat.computerAccess')
    return (
        <div className="space-y-2">
            {routinesOff && <p className="text-xs text-warning">{t('screenGrant.routinesOff')}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
                <Button size="sm" variant="destructive" disabled={disabled} onClick={onDeny} data-hitl="decline">
                    {t('deny')}
                </Button>
                <AllowSplitButton label={t('screenGrant.allowOnce')} menuLabel={t('screenGrant.moreDurations')} disabled={disabled} onAllow={() => onAllow('once')}>
                    <DropdownMenuLabel>{t('screenGrant.allWindows', { app })}</DropdownMenuLabel>
                    {SCREEN_GRANT_LASTING.map(duration => (
                        <DropdownMenuItem key={duration} onSelect={() => onAllow(duration)} className="whitespace-nowrap">
                            {t(`screenGrant.menu.${duration}`)}
                        </DropdownMenuItem>
                    ))}
                </AllowSplitButton>
            </div>
        </div>
    )
}
