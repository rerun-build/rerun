'use client'

import { ThreadDividerLine } from '@/components/chat/ThreadDividerLine'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useChatErrorCopy } from '@/hooks/useChatErrorCopy'
import { CalendarClockIcon, ChevronDownIcon, TriangleAlertIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { friendlyError, type RoutineRunLine } from '@rerun/contracts'
import { messageTime } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { type ReactNode, useState } from 'react'

function FoldedDivider({ icon, summary, destructive = false, children }: { icon: ReactNode; summary: string; destructive?: boolean; children: ReactNode }) {
    const [open, setOpen] = useState(false)
    return (
        <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
            <ThreadDividerLine icon={null}>
                <CollapsibleTrigger className={cn('flex min-w-0 items-center gap-1.5 rounded-md transition-colors hover:text-foreground', destructive && 'text-destructive hover:text-destructive')}>
                    {icon}
                    <span className="min-w-0 whitespace-normal text-center">{summary}</span>
                    <ChevronDownIcon className={cn('size-3 shrink-0 transition-transform', open && 'rotate-180')} />
                </CollapsibleTrigger>
            </ThreadDividerLine>
            <CollapsibleContent>{children}</CollapsibleContent>
        </Collapsible>
    )
}

// Each streak of routine checks that found nothing new folds into one wave line between the messages (RER-1295).
function QuietRunsDivider({ runs, next }: { runs: string[]; next: string | null }) {
    const t = useTranslations('chat.routineRuns')
    const locale = useLocale()
    const last = runs.at(-1)
    if (!last) return null
    return (
        <FoldedDivider icon={<CalendarClockIcon className="size-3.5 shrink-0" />} summary={t('quietSummary', { count: runs.length, time: messageTime(last, locale) })}>
            <div className="flex flex-col items-center gap-2 pb-1">
                <div className="flex flex-wrap justify-center gap-1.5">
                    {runs.map(at => (
                        <span key={at} className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 text-xs text-muted-foreground tabular-nums">
                            {messageTime(at, locale)}
                        </span>
                    ))}
                </div>
                {next && <p className="text-xs text-muted-foreground">{t('nextRun', { time: messageTime(next, locale) })}</p>}
            </div>
        </FoldedDivider>
    )
}

function FailedRunDivider({ at, next, error }: { at: string; next: string | null; error: string | null }) {
    const t = useTranslations('chat.routineRuns')
    const tErrors = useChatErrorCopy()
    const locale = useLocale()
    const time = messageTime(at, locale)
    return (
        <FoldedDivider icon={<TriangleAlertIcon className="size-3.5 shrink-0" />} summary={next ? t('failedSummary', { time, next: messageTime(next, locale) }) : t('failedSummaryNoRetry', { time })} destructive>
            <p className="px-6 pb-1 text-center text-xs text-muted-foreground">{friendlyError(error ?? '', tErrors, { quoteReason: false })}</p>
        </FoldedDivider>
    )
}

export function RoutineRunLines({ lines }: { lines: RoutineRunLine[] | undefined }) {
    return lines?.map(line => (line.kind === 'quiet' ? <QuietRunsDivider key={line.key} runs={line.runs} next={line.next} /> : <FailedRunDivider key={line.key} at={line.at} next={line.next} error={line.error} />))
}
