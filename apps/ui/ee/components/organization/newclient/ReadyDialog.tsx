'use client'

import { shortDate } from '@rerun/i18n/format'
import { MOTION } from '@rerun/ui/motion'
import { GlowButton } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { CreatedClient } from '@/ee/lib/organizations/new-client'
import { TriangleAlertIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

import { Buddies } from '../getting-started/Buddies'

type ReadyDialogProps = { client: CreatedClient; trialEndsAt: string | null; backLabel: string; opening: boolean; onOpen: () => void; onCopied: () => void; onBack: () => void }

// Its client exists: who has the invite, and where to go next.
export function ReadyDialog({ client, trialEndsAt, backLabel, opening, onOpen, onCopied, onBack }: ReadyDialogProps) {
    const t = useTranslations('organization.newClient.ready')
    const locale = useLocale()
    const { copy } = useCopy()
    const { name, invited, inviteUrl, creditFailed } = client
    const copyLink = async (url: string) => {
        if (!(await copy(url))) return
        toast.success(t('linkCopied'))
        onCopied()
    }
    return (
        <Dialog open onOpenChange={open => !open && !opening && onBack()}>
            <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="max-h-[calc(100dvh-2rem)] overflow-y-auto px-5 py-12 sm:max-w-2xl">
                <motion.div {...MOTION.rise} className="mx-auto flex w-full max-w-lg flex-col items-center gap-5 text-center">
                    <Buddies size={72} />
                    <div className="space-y-2">
                        <DialogTitle className="text-3xl leading-[1.05] font-semibold tracking-[-0.035em] text-balance break-words">{t('title', { name })}</DialogTitle>
                        <DialogDescription className="text-base text-pretty break-words text-muted-foreground">
                            {invited.length === 0 ? t('alone') : invited.length === 1 ? t('invitedOne', { email: invited[0] }) : t('invited', { count: invited.length })}
                        </DialogDescription>
                        {trialEndsAt && <p className="text-sm text-muted-foreground">{t('trial', { date: shortDate(trialEndsAt, locale) })}</p>}
                    </div>
                    {creditFailed && (
                        <p role="alert" className="flex items-start gap-2 text-sm text-pretty text-warning">
                            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                            {t('creditFailed')}
                        </p>
                    )}
                    {inviteUrl && (
                        <Button variant="ghost" size="sm" onClick={() => void copyLink(inviteUrl)}>
                            {t('copyLink')}
                        </Button>
                    )}
                    <div className="flex w-full flex-col gap-3 sm:flex-row-reverse">
                        <div className="min-w-0 sm:flex-1">
                            <GlowButton fill busy={opening} onClick={onOpen}>
                                <span className="block max-w-48 truncate">{t('open', { name })}</span>
                            </GlowButton>
                        </div>
                        <Button variant="outline" className="h-13 rounded-full sm:flex-1" disabled={opening} onClick={onBack}>
                            {backLabel}
                        </Button>
                    </div>
                </motion.div>
            </DialogContent>
        </Dialog>
    )
}

type NotCreatedDialogProps = { name: string; trial: boolean; retrying: boolean; error: string | null; onRetry: () => void; onLeave: () => void }

// The card went through and the client could not be made: it waits, and asking again never charges twice.
export function NotCreatedDialog({ name, trial, retrying, error, onRetry, onLeave }: NotCreatedDialogProps) {
    const t = useTranslations('organization.newClient.checkout')
    return (
        <Dialog open onOpenChange={open => !open && !retrying && onLeave()}>
            <DialogContent className="px-5 py-12 sm:max-w-lg">
                <div className="flex flex-col items-center gap-5 text-center">
                    <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-warning">
                        <TriangleAlertIcon className="size-6" />
                    </span>
                    <div className="space-y-2">
                        <DialogTitle className="text-2xl font-semibold tracking-[-0.03em] text-balance break-words">{trial ? t('notCreated.titleTrial', { name }) : t('notCreated.title', { name })}</DialogTitle>
                        <DialogDescription className="text-pretty">{t('notCreated.line')}</DialogDescription>
                    </div>
                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    )}
                    <Button size="lg" loading={retrying} onClick={onRetry}>
                        {t('tryAgain')}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    )
}

// Back from the bank of the card: what it said is being read.
export function ReturningDialog({ slow }: { slow: boolean }) {
    const t = useTranslations('organization.newClient.checkout')
    return (
        <Dialog open>
            <DialogContent showCloseButton={false} className="px-5 py-12 sm:max-w-lg">
                <div aria-busy className="flex flex-col items-center gap-5 text-center">
                    <Buddies />
                    <div className="space-y-2">
                        <DialogTitle className="text-2xl font-semibold tracking-[-0.03em]">{t('wait')}</DialogTitle>
                        <DialogDescription className="text-pretty">{slow ? t('slow') : t('returning')}</DialogDescription>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    )
}
