'use client'

import { remoteHandleFromName, type RemoteOs } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ComputerHandle } from '@/components/computers/ComputerBits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DownloadIcon, MonitorIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// Where the card is read: in the desktop app it links the computer it runs on, on the web it can only
// send the person to the desktop app, where the same card waits in the same conversation.
export type ComputerLinkPlace = { kind: 'desktop'; os: RemoteOs; suggestedName: string } | { kind: 'web' }

export type ComputerLinkStep = { step: 'offer' } | { step: 'linking' } | { step: 'linked'; handle: string } | { step: 'skipped' }

type ComputerLinkCardProps = {
    place: ComputerLinkPlace
    state: ComputerLinkStep
    reason?: string
    coworkerName?: string
    downloadUrl: string
    onLink: (name: string) => void
    onSkip: () => void
}

export type ComputerLinkOutcome = Extract<ComputerLinkStep, { step: 'linked' | 'skipped' }>

// What the person chose, as the thread keeps it once the card is answered.
export function ComputerLinkReceipt({ outcome, coworkerName, className }: { outcome: ComputerLinkOutcome; coworkerName?: string; className?: string }) {
    const t = useTranslations('chat.computerLink')
    if (outcome.step === 'skipped') return <p className={cn('text-sm text-muted-foreground', className)}>{t('skipped')}</p>
    return (
        <div className={cn('flex min-w-0 items-center gap-2 text-sm text-muted-foreground', className)}>
            <GlassStatus />
            <span className="min-w-0 truncate">{t.rich('linked', { coworker: coworkerName || 'none', handle: () => <ComputerHandle handle={outcome.handle} /> })}</span>
        </div>
    )
}

// The card a coworker ends its turn on when the job needs the person's own computer and none is
// linked: the link form itself, in the thread, and the coworker picks up once it is linked.
// Approvals and allowed folders stay as they are: linking lends nothing a command has not asked for.
export function ComputerLinkCard({ place, state, reason, coworkerName, downloadUrl, onLink, onSkip }: ComputerLinkCardProps) {
    const t = useTranslations('chat.computerLink')
    const tDialog = useTranslations('computers.linkDialog')
    const [name, setName] = useState(place.kind === 'desktop' ? place.suggestedName : '')

    if (state.step === 'skipped' || state.step === 'linked') return <ComputerLinkReceipt outcome={state} coworkerName={coworkerName} />

    const linking = state.step === 'linking'
    const handle = remoteHandleFromName(name) || 'computer'
    const skip = (
        <Button size="sm" variant="ghost" disabled={linking} onClick={onSkip}>
            {t('notNow')}
        </Button>
    )

    return (
        <div className="@container relative space-y-3 overflow-hidden rounded-lg border border-border bg-muted/30 px-4 pt-3 pb-4" data-hitl="computer-link">
            <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} />
            <div className="relative flex items-center gap-2.5 text-sm">
                <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{coworkerName ? t('askedBy', { coworker: coworkerName }) : t('title')}</span>
            </div>
            {reason && <p className="relative text-sm text-foreground">{reason}</p>}
            {place.kind === 'desktop' ? (
                <form
                    className="relative space-y-3"
                    onSubmit={event => {
                        event.preventDefault()
                        if (name.trim()) onLink(name)
                    }}
                >
                    <div className="space-y-1.5">
                        <Input id="chat-link-computer-name" label={t('name')} value={name} maxLength={100} disabled={linking} onChange={event => setName(event.target.value)} />
                        <p className="text-xs text-muted-foreground">{t.rich('handle', { handle: () => <ComputerHandle handle={handle} /> })}</p>
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                        <p>{tDialog('everyone')}</p>
                        <p>{t('guarded')}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        {skip}
                        <Button type="submit" size="sm" disabled={linking || !name.trim()}>
                            {linking ? t('linking') : t('link')}
                        </Button>
                    </div>
                </form>
            ) : (
                <div className="relative space-y-3">
                    <p className="text-xs text-muted-foreground">{t('webHint')}</p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        {skip}
                        <Button size="sm" asChild>
                            <a href={downloadUrl} target="_blank" rel="noopener noreferrer">
                                <DownloadIcon className="size-3.5" />
                                {t('getApp')}
                            </a>
                        </Button>
                    </div>
                </div>
            )}
        </div>
    )
}
