'use client'

import { MOTION } from '@rerun/ui/motion'
import { QUICK_REACTIONS, type ReactionChip } from '@rerun/contracts'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

// The emojis set on a message, under it: a click adds or takes back the person's own.
export function MessageReactionChips({ chips, isUser, onToggle }: { chips: readonly ReactionChip[]; isUser: boolean; onToggle: (emoji: string) => void }) {
    const t = useTranslations('chat.reactions')
    if (chips.length === 0) return null
    return (
        <div data-message-actions="" className={cn('mt-1 flex flex-wrap gap-1', isUser ? 'self-end' : 'self-start')} onClick={event => event.stopPropagation()}>
            <AnimatePresence initial={false}>
                {chips.map(chip => (
                    <motion.button
                        key={chip.emoji}
                        type="button"
                        layout
                        {...MOTION.pop}
                        aria-pressed={chip.mine}
                        aria-label={t('chip', { emoji: chip.emoji, count: chip.count, mine: String(chip.mine) })}
                        onClick={() => onToggle(chip.emoji)}
                        className={cn('flex h-6 min-w-9 items-center justify-center gap-1 rounded-full border px-2 text-sm hover:bg-accent/40 ease-standard duration-(--motion-fast)', chip.mine ? 'border-foreground/40 text-foreground' : 'border-border text-muted-foreground')}
                    >
                        <span>{chip.emoji}</span>
                        {chip.count > 1 && <span className="text-xs tabular-nums">{chip.count}</span>}
                    </motion.button>
                ))}
            </AnimatePresence>
        </div>
    )
}

// The eight quick reactions, in the bar under a selected message.
export function QuickReactions({ chips, onReact }: { chips: readonly ReactionChip[]; onReact: (emoji: string) => void }) {
    const t = useTranslations('chat.reactions')
    return (
        <div className="flex items-center border-b border-border p-1">
            {QUICK_REACTIONS.map(({ emoji, key }) => {
                const mine = chips.some(chip => chip.emoji === emoji && chip.mine)
                return (
                    <button key={key} type="button" aria-pressed={mine} aria-label={t(`names.${key}`)} onClick={() => onReact(emoji)} className={cn('flex size-8 items-center justify-center rounded-md text-base hover:bg-accent/40 ease-standard duration-(--motion-fast)', mine && 'bg-accent')}>
                        {emoji}
                    </button>
                )
            })}
        </div>
    )
}
