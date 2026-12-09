'use client'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { CopyIcon, TriangleAlertIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'
import { routineFrequency } from '@/lib/schedules/cron'
import type { Schedule, Trigger } from '@rerun/contracts'
import { timeAgo } from '@rerun/i18n/format'
import { Badge, GlassStatus } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { type ComponentProps, type ReactNode } from 'react'

// The webhook's or the routine's name on the divider, now a way in: dotted until hovered, like a definition.
export function TriggerNameLink({ name, ...props }: { name: string } & ComponentProps<'button'>) {
    return (
        <button type="button" className="min-w-0 truncate font-medium text-foreground underline decoration-muted-foreground/50 decoration-dotted underline-offset-2 transition-colors hover:decoration-foreground hover:decoration-solid" {...props}>
            {name}
        </button>
    )
}

export function TriggerStatusBadge({ enabled }: { enabled: boolean }) {
    const t = useTranslations('chat.triggerOrigin')
    return (
        <Badge tone={enabled ? 'green' : 'neutral'} size="xs" glow={false} className="shrink-0">
            {enabled ? t('active') : t('paused')}
        </Badge>
    )
}

function FactRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-xs text-foreground">{children}</dd>
        </>
    )
}

function CopyUrl({ url }: { url: string }) {
    const t = useTranslations('chat.triggerOrigin')
    const { copied, copy } = useCopy(1500)
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 truncate font-mono">{url}</span>
            <button type="button" aria-label={t('copyUrl')} className="shrink-0 text-muted-foreground transition-colors hover:text-foreground" onClick={() => copy(url)}>
                {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3" />}
            </button>
        </span>
    )
}

function Facts({ children }: { children: ReactNode }) {
    return <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2">{children}</dl>
}

export function TriggerFacts({ trigger, url }: { trigger: Trigger; url: string }) {
    const t = useTranslations('chat.triggerOrigin')
    const locale = useLocale()
    const calls = trigger.lastFiredAt ? t('callsValue', { count: trigger.fireCount, when: timeAgo(trigger.lastFiredAt, locale) }) : t('callsNever')

    return (
        <Facts>
            {url && (
                <FactRow label={t('url')}>
                    <CopyUrl url={url} />
                </FactRow>
            )}
            <FactRow label={t('calls')}>{calls}</FactRow>
        </Facts>
    )
}

export function RoutineFacts({ schedule }: { schedule: Schedule }) {
    const t = useTranslations('chat.triggerOrigin')
    const tAgent = useTranslations('agent')
    const locale = useLocale()
    const when = routineFrequency(schedule, tAgent, locale)

    return (
        <Facts>
            {when && <FactRow label={t('when')}>{when}</FactRow>}
            <FactRow label={t('lastRun')}>{schedule.lastRunAt ? timeAgo(schedule.lastRunAt, locale) : t('lastRunNever')}</FactRow>
        </Facts>
    )
}

export function TriggerInstruction({ body }: { body: string }) {
    const t = useTranslations('chat.triggerOrigin')
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{t('instruction')}</span>
            <div className="rounded-lg bg-muted/60 px-3 py-2">
                <p className="line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed text-foreground">{body}</p>
            </div>
        </div>
    )
}

export function OriginDeletedNotice({ title, description }: { title: string; description: string }) {
    return (
        <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertTitle>{title}</AlertTitle>
            <AlertDescription>{description}</AlertDescription>
        </Alert>
    )
}
