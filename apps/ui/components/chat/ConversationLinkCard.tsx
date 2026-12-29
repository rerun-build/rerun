'use client'

import type { ConversationLink } from '@rerun/contracts'
import { calendarDaysBetween, messageDayLabel, messageTime } from '@rerun/i18n/format'
import { CoworkerFace } from '@rerun/ui/inbox'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { CardCarousel, Icon, PANEL_CARD } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { ArchiveIcon, CalendarClock, ChevronRightIcon, MessagesSquare } from '@/lib/icons'
import { cn } from '@/lib/utils'

// A card per conversation with the message that opened it, several in the kit's carousel.
// Each card rises on its own: in the Chief of Staff's chat a list's variants never reached them (RER-1650).
export function ConversationLinkCard({ links, onOpen }: { links: ConversationLink[]; onOpen: (link: ConversationLink) => void }) {
    const t = useTranslations('chat.conversationLink')
    if (links.length === 0) return null
    if (links.length === 1) {
        return (
            <Appear className="max-w-md">
                <ConversationLinkTile link={links[0]} onOpen={onOpen} />
            </Appear>
        )
    }
    return (
        <CardCarousel inset label={t('found')} className="gap-2" itemClassName="w-64 shrink-0 snap-start">
            {links.map((link, index) => (
                <Appear key={link.id} delay={staggerDelay(index)} className="h-full">
                    <ConversationLinkTile link={link} onOpen={onOpen} />
                </Appear>
            ))}
        </CardCarousel>
    )
}

function ConversationLinkTile({ link, onOpen }: { link: ConversationLink; onOpen: (link: ConversationLink) => void }) {
    const t = useTranslations('chat.conversationLink')
    const locale = useLocale()
    const when = calendarDaysBetween(new Date(link.updatedAt), new Date()) === 0 ? messageTime(link.updatedAt, locale) : messageDayLabel(link.updatedAt, locale)
    return (
        <div className={cn(PANEL_CARD, 'flex h-full flex-col gap-2.5 p-3')}>
            <div className="flex min-w-0 items-center gap-2.5">
                {link.coworker ? <CoworkerFace agentId={link.coworker.agentId} size={28} /> : <Icon icon={link.automationName ? CalendarClock : MessagesSquare} size="sm" />}
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-foreground">{link.title}</span>
                    <span className="truncate text-xs text-muted-foreground">{link.coworker ? t('withCoworker', { name: link.coworker.name, when }) : when}</span>
                </div>
                {link.archived && (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                        <ArchiveIcon aria-hidden className="size-3" />
                        {t('archived')}
                    </span>
                )}
            </div>
            {(link.firstMessage || link.automationName) && <p className="line-clamp-2 border-s-2 border-border ps-2.5 text-xs text-muted-foreground">{link.automationName ?? link.firstMessage}</p>}
            <Button size="sm" variant="outline" className="mt-auto self-start" onClick={() => onOpen(link)} aria-label={t('openTitle', { title: link.title })}>
                {t('open')}
                <ChevronRightIcon className="rtl:rotate-180" />
            </Button>
        </div>
    )
}
