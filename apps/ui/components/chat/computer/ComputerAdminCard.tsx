'use client'

import { ADMIN_DURATIONS, expiryOf } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { GlassStatus, Icon, ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { ComputerHandle } from '@/components/computers/ComputerBits'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { ShieldAlertIcon } from '@/lib/icons'

import { AllowSplitButton } from './AllowSplitButton'

type ComputerAdminCardProps = {
    coworkerName?: string
    computer: string
    reason: string
    commands: string[]
    // Where they run, null for the working folder of the computer.
    folder: string | null
    // Set for anyone but the person who linked the computer: who the card waits for, empty when unknown.
    waitingFor?: string
    // No password in the computer's keychain yet, or its owner did not open it to their other devices.
    needsPassword?: boolean
    // Why Admin commands could not be read: with no `onAllow` then, the card can only be declined.
    unread?: ReactNode
    // The yes is on its way to the computer.
    allowing: boolean
    answer: 'allowed' | 'declined' | null
    onAllow?: (until: string | null) => void
    onDecline: () => void
}

// A coworker stopped on a sudo its computer does not lend: the person who linked it lends Admin
// commands from the chat, wherever they are. Anyone else sees who it waits for.
export function ComputerAdminCard({ coworkerName, computer, reason, commands, folder, waitingFor, needsPassword, unread, allowing, answer, onAllow, onDecline }: ComputerAdminCardProps) {
    const t = useTranslations('chat.computerAdmin')
    const tAccess = useTranslations('chat.computerAccess')
    const tDurations = useTranslations('computers.detail.coworkers.durations')

    const coworker = coworkerName || 'none'
    const blocked = waitingFor !== undefined ? t('ownerOnly', { owner: waitingFor || 'none' }) : needsPassword ? t('needsPassword') : null

    if (answer) {
        return (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
                {answer === 'allowed' && <GlassStatus size="sm" />}
                {answer === 'allowed' ? t('allowed', { coworker }) : t('declined')}
            </p>
        )
    }

    return (
        <div className="relative space-y-2.5 overflow-hidden rounded-lg px-4 pt-3 pb-4" data-hitl="computer-admin">
            <BorderBeam animated pattern="arcs" tone="orange" glow width={1} duration={7} />
            <div className="flex items-center gap-2.5 text-sm">
                <Icon size="sm" tone="orange" icon={ShieldAlertIcon} className="bg-warning/10 text-foreground" />
                <span className="min-w-0 flex-1 font-medium text-foreground">{t.rich('title', { coworker, computer: () => <ComputerHandle handle={computer} /> })}</span>
            </div>
            {reason && <p className="text-sm text-foreground">{reason}</p>}
            {folder && <p className="font-mono text-xs break-all text-muted-foreground">{tAccess('inFolder', { folder })}</p>}
            <ScrollFade className="max-h-[22vh] rounded bg-background">
                <code className="block px-2 py-1.5 font-mono text-xs break-all whitespace-pre-wrap text-foreground">{commands.join('\n')}</code>
            </ScrollFade>
            {unread ?? <p className="text-xs text-muted-foreground">{blocked ?? t('note')}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
                <Button size="sm" variant="outline" disabled={allowing} onClick={onDecline} data-hitl="decline">
                    {t('notNow')}
                </Button>
                {!blocked && onAllow && (
                    <AllowSplitButton label={t('tonight')} menuLabel={t('more')} disabled={allowing} loading={allowing} onAllow={() => onAllow(expiryOf('tonight'))}>
                        {ADMIN_DURATIONS.map(duration => (
                            <DropdownMenuItem key={duration} onSelect={() => onAllow(expiryOf(duration))}>
                                {tDurations(duration)}
                            </DropdownMenuItem>
                        ))}
                    </AllowSplitButton>
                )}
            </div>
        </div>
    )
}
