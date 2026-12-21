'use client'

import { isMeetingOngoing, MEETING_PROVIDER_NAMES, meetingStepTone, type Meeting, type MeetingProvider, type MeetingRecap, type MeetingStepTone } from '@rerun/contracts'
import { formatDuration, messageTime } from '@rerun/i18n/format'
import { AnimatedList, AnimatedListItem, Appear } from '@rerun/ui/motion'
import { useLocale, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { ExternalLinkIcon, LogOutIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

type MeetingBlockProps = {
    meeting: Meeting
    busy?: boolean
    // On the composer during the call: as wide as it, and only the latest steps.
    docked?: boolean
    onOpen?: () => void
    onLeave?: () => void
    onRetry?: () => void
}

const DOCKED_EVENTS = 2

const PROVIDER_LOGO: Record<MeetingProvider, string> = {
    meet: '/services/google-meet.svg',
    teams: '/services/microsoft-teams.png',
    zoom: '/services/zoom.svg',
}

export function MeetingBlock({ meeting, busy = false, docked = false, onOpen, onLeave, onRetry }: MeetingBlockProps) {
    const t = useTranslations('chat.meeting')
    const locale = useLocale()
    const ongoing = isMeetingOngoing(meeting.state)
    const skipped = docked ? Math.max(0, meeting.events.length - DOCKED_EVENTS) : 0
    const events = meeting.events.slice(skipped)

    return (
        <div className={cn('w-full overflow-hidden rounded-lg border border-border bg-muted/30', !docked && 'max-w-md')}>
            <div className="flex items-center gap-3 p-3">
                <MeetingProviderMark provider={meeting.provider} />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{meeting.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                        {MEETING_PROVIDER_NAMES[meeting.provider]}
                        {meeting.state === 'ended' && meeting.elapsedMs !== undefined && ` · ${formatDuration(meeting.elapsedMs, locale)}`}
                    </p>
                </div>
                <MeetingActions meeting={meeting} busy={busy} onOpen={onOpen} onLeave={onLeave} onRetry={onRetry} />
            </div>
            {events.length > 0 && (
                <AnimatedList as="ol" appearOnMount={false} className="flex flex-col border-t border-border px-3 pt-2.5">
                    {events.map((event, index) => {
                        const first = index === 0 && skipped === 0
                        const last = index === events.length - 1
                        const tone = meetingStepTone(event.kind, last && ongoing)
                        return (
                            <AnimatedListItem as="li" key={`${event.at}-${event.kind}`} className="grid grid-cols-[12px_1fr] gap-x-3">
                                <StepRail tone={tone} first={first} last={last} />
                                <div className="min-w-0 pb-3">
                                    <p className="flex items-baseline gap-2 text-xs leading-4">
                                        <span className="font-medium text-foreground">{t(`event.${event.kind}`)}</span>
                                        <EventTime at={event.at} />
                                    </p>
                                    {event.kind === 'failed' && meeting.failure && <p className="text-xs text-destructive">{t(`failure.${meeting.failure}`)}</p>}
                                    {event.text && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{event.text}</p>}
                                </div>
                            </AnimatedListItem>
                        )
                    })}
                </AnimatedList>
            )}
            <Appear preset="collapse" show={meeting.recap !== undefined} initial={false}>
                {meeting.recap && (
                    <div className="border-t border-border p-3">
                        <RecapBody recap={meeting.recap} />
                    </div>
                )}
            </Appear>
        </div>
    )
}

// The line runs through the centre of every dot, unbroken from the first step to the last.
function StepRail({ tone, first, last }: { tone: MeetingStepTone; first: boolean; last: boolean }) {
    return (
        <div className="relative flex justify-center">
            {!first && <span aria-hidden className="absolute left-1/2 top-0 h-2 w-px -translate-x-1/2 bg-border" />}
            {!last && <span aria-hidden className="absolute bottom-0 left-1/2 top-2 w-px -translate-x-1/2 bg-border" />}
            <span className="relative z-10 mt-1 grid size-2 place-items-center">
                {tone === 'live' && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-success/50" />}
                <span className={cn('size-2 rounded-full ring-2 ring-background', DOT[tone])} />
            </span>
        </div>
    )
}

const DOT: Record<MeetingStepTone, string> = {
    muted: 'bg-muted-foreground/40',
    attention: 'bg-attention',
    destructive: 'bg-destructive',
    live: 'bg-success',
}

function MeetingActions({ meeting, busy, onOpen, onLeave, onRetry }: Pick<MeetingBlockProps, 'meeting' | 'busy' | 'onOpen' | 'onLeave' | 'onRetry'>) {
    const t = useTranslations('chat.meeting')
    if (meeting.state === 'failed') {
        return (
            <Button variant="outline" size="sm" disabled={busy} onClick={onRetry}>
                {t('retry')}
            </Button>
        )
    }
    if (meeting.state === 'ended') return null
    return (
        <div className="flex shrink-0 items-center gap-1">
            <Button variant="outline" size="icon-sm" onClick={onOpen} aria-label={t('open')} title={t('open')}>
                <ExternalLinkIcon className="size-3.5" />
            </Button>
            <Button variant="ghost" size="icon-sm" disabled={busy} onClick={onLeave} aria-label={t('leave')} title={t('leave')}>
                <LogOutIcon className="size-3.5" />
            </Button>
        </div>
    )
}

function RecapBody({ recap }: { recap: MeetingRecap }) {
    const t = useTranslations('chat.meeting')
    return (
        <div className="flex flex-col gap-2 text-xs">
            <p className="text-foreground">{recap.summary}</p>
            {recap.actions.length > 0 && (
                <div className="flex flex-col gap-1">
                    <p className="font-medium text-muted-foreground">{t('actions', { count: recap.actions.length })}</p>
                    <ul className="flex flex-col gap-1">
                        {recap.actions.map(action => (
                            <li key={action} className="flex gap-2 text-foreground">
                                <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground" />
                                {action}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    )
}

function EventTime({ at }: { at: string }) {
    const locale = useLocale()
    return <span className="shrink-0 tabular-nums text-muted-foreground">{messageTime(at, locale)}</span>
}

export function MeetingProviderMark({ provider }: { provider: MeetingProvider }) {
    const logo = PROVIDER_LOGO[provider]
    return (
        <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-background" title={MEETING_PROVIDER_NAMES[provider]}>
            <img src={logo} alt={MEETING_PROVIDER_NAMES[provider]} className="size-[62%] object-contain" />
        </span>
    )
}
