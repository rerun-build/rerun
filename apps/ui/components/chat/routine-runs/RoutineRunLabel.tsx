'use client'

import { CalendarClockIcon } from '@/lib/icons'
import { messageTime } from '@rerun/i18n/format'
import { useLocale } from 'next-intl'
import type { ReactNode } from 'react'

// Over a message a routine run wrote in its conversation: which routine, and when (RER-1295).
export function RoutineRunLabel({ name, at }: { name: ReactNode; at?: string }) {
    const locale = useLocale()
    return (
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarClockIcon className="size-3.5 shrink-0" />
            <span className="flex min-w-0 items-center truncate [&_*]:font-normal [&_*]:text-muted-foreground">{name}</span>
            {at && (
                <>
                    <span aria-hidden>·</span>
                    <span className="shrink-0 tabular-nums">{messageTime(at, locale)}</span>
                </>
            )}
        </div>
    )
}
