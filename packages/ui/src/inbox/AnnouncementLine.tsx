'use client'

import { BorderBeam } from '../BorderBeam'
import { cn } from '../cn'
import { BellIcon } from '../icons'
import { useKitTranslations, useUiLocale } from '../locale'
import { shortRelativeTime } from '../time'
import { ATTENTION_STATUS_META } from './attention'
import { AttentionBuddy } from './AttentionBuddy'
import { MemberAvatar } from './MemberAvatar'
import { SystemMark } from './SystemMark'
import { statusSentence } from './status-sentence'
import type { InboxAnnouncement } from './types'

// `wrap`: the message takes two lines, for a column too narrow for one.
export function AnnouncementLine({ announcement, animated, wrap = false }: { announcement: InboxAnnouncement; animated: boolean; wrap?: boolean }) {
    const locale = useUiLocale()
    const t = useKitTranslations()
    const { item, bundled, loud } = announcement
    if (bundled > 1) {
        return (
            <span className="flex h-[38px] items-center gap-2.5 px-3 text-sm text-foreground">
                <span className="relative flex">
                    <BellIcon className="size-4" />
                    <span aria-hidden className="absolute -top-0.5 -end-0.5 flex size-2">
                        <span className="absolute inset-0 animate-ping rounded-full bg-destructive motion-reduce:hidden" />
                        <span className="relative size-2 rounded-full bg-destructive ring-2 ring-card" />
                    </span>
                </span>
                <span>{t.rich('inbox.newUpdates', { count: bundled, b: chunks => <span className="font-semibold tabular-nums">{chunks}</span> })}</span>
            </span>
        )
    }
    const meta = ATTENTION_STATUS_META[item.status] ?? ATTENTION_STATUS_META.waiting_human
    return (
        <>
            {loud && <BorderBeam pattern="arcs" tone={meta.beam} animated={animated} glow width={1} duration={4} />}
            <span className="relative flex min-w-0 items-start gap-2.5 p-2.5">
                {item.system ? <SystemMark /> : item.actor ? <MemberAvatar name={item.actor.name} photo={item.actor.avatarUrl} size={28} className="mt-0.5" /> : <AttentionBuddy agentId={item.agentId} status={item.status} />}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-xs text-muted-foreground">{item.system ? item.system.name : item.actor ? item.title : item.title ? `${item.agentName} · ${item.title}` : item.agentName}</span>
                        {item.updatedAt && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{shortRelativeTime(item.updatedAt, locale)}</span>}
                    </span>
                    <span className={cn('text-sm font-medium text-foreground', wrap ? 'line-clamp-2' : 'truncate')}>{item.system ? item.title : (item.message ?? statusSentence(item, t))}</span>
                </span>
            </span>
        </>
    )
}
