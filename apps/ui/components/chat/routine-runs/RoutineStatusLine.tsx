'use client'

import { ThreadDividerDot, ThreadDividerLine } from '@/components/chat/ThreadDividerLine'
import { CalendarClockIcon, PauseIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

// The line of a routine run while it checks, and the last line of the conversation once it is paused.
export function RoutineStatusLine({ name, status }: { name: ReactNode; status: 'running' | 'paused' }) {
    const t = useTranslations('chat.routineRuns')
    const running = status === 'running'
    return (
        <ThreadDividerLine flowing={running} icon={running ? <CalendarClockIcon className="size-3.5 shrink-0" /> : <PauseIcon className="size-3.5 shrink-0" />}>
            {typeof name === 'string' ? <span className="min-w-0 truncate font-medium text-foreground">{name}</span> : name}
            <ThreadDividerDot />
            {running ? t('checking') : t('paused')}
        </ThreadDividerLine>
    )
}
