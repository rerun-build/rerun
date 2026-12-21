'use client'

import { HOP, LAND } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { type PointerEvent, type ReactNode, useState } from 'react'

import { useDetailsOpen } from '@/components/workspace-view/useDetailsOpen'
import { cn } from '@/lib/utils'
import { useSimpleDetailsStore } from '@/stores/simple-details.store'

// On the surface of a chat that holds a portrait: the transcript starts under it, and once the conversation
// has scrolled (`[data-chat-scrolled]`) the veil shows and every `[data-portrait-fold]` folds away. An empty
// chat (`[data-chat-empty]`) already shows the face large: the portrait folds there too, its pill stays.
export const PORTRAIT_HOST =
    '[--chat-top:6rem] has-[[data-chat-scrolled]]:[--chat-veil:1] has-[[data-chat-scrolled]]:[&_[data-portrait-fold]]:grid-rows-[0fr] has-[[data-chat-scrolled]]:[&_[data-portrait-fold]]:opacity-0 has-[[data-chat-empty]]:[&_[data-portrait-fold]]:grid-rows-[0fr] has-[[data-chat-empty]]:[&_[data-portrait-fold]]:opacity-0'

/**
 * Centred at the top of the chat: the coworker, or the Chief of Staff, standing on a small pill of its name,
 * which opens or closes its card. Under the pointer it hops off the pill and leans toward it; the pill only
 * takes its hover tint. It stays up while the card is open. Once the conversation has scrolled, it folds away
 * and the pill alone stays, unless the card is open. `face` is drawn at 44px.
 */
export function ChatPortrait({ face, name }: { face: ReactNode; name: string }) {
    const t = useTranslations('workspaceView.chat')
    const open = useDetailsOpen()
    const [hovered, setHovered] = useState(false)
    const up = open || hovered

    const lean = (event: PointerEvent<HTMLButtonElement>) => {
        const box = event.currentTarget.getBoundingClientRect()
        const look = Math.max(-1, Math.min(1, (event.clientX - box.left - box.width / 2) / (box.width / 2)))
        event.currentTarget.style.setProperty('--look', look.toFixed(2))
    }
    const settle = (event: PointerEvent<HTMLButtonElement>) => {
        event.currentTarget.style.setProperty('--look', '0')
        setHovered(false)
    }

    return (
        <div className="pointer-events-none absolute inset-x-12 top-0 z-20 flex justify-center">
            <button
                type="button"
                aria-label={t('cardToggle', { open: open ? 'yes' : 'no', name })}
                aria-expanded={open}
                onClick={() => useSimpleDetailsStore.getState().setWanted(!open)}
                onPointerEnter={() => setHovered(true)}
                onPointerMove={lean}
                onPointerLeave={settle}
                onFocus={event => event.currentTarget.matches(':focus-visible') && setHovered(true)}
                onBlur={() => setHovered(false)}
                className="group/portrait pointer-events-auto flex max-w-full flex-col items-center rounded-3xl px-4 pt-3 pb-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
                <span data-portrait-fold={open ? undefined : ''} className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-(--motion-fast) ease-standard">
                    <span className="relative z-20 flex min-h-0 justify-center overflow-hidden px-3 pt-4">
                        <motion.span initial={false} animate={up ? HOP : LAND} style={{ transformOrigin: '50% 100%' }} className="flex">
                            <span className={cn('flex transition-[rotate] duration-(--motion-slow) ease-standard [&_svg>ellipse]:hidden', up && 'rotate-[calc(var(--look,0)*7deg)]')}>{face}</span>
                        </motion.span>
                    </span>
                </span>
                <span className="relative z-10 -mt-1.5 flex h-7 max-w-full items-center rounded-full border border-border/50 bg-background/85 px-3 text-xs font-semibold shadow-sm backdrop-blur-xl transition-[background-color,box-shadow] duration-(--motion-fast) ease-standard group-hover/portrait:bg-accent/40">
                    <span
                        aria-hidden
                        data-portrait-fold={open ? undefined : ''}
                        className={cn(
                            'pointer-events-none absolute start-1/2 -top-1 -ms-[17px] h-2 w-[34px] translate-x-[calc(var(--look,0)*3px)] rounded-full bg-[radial-gradient(closest-side,rgb(0_0_0/0.32),transparent)] transition-[scale,opacity,translate] duration-(--motion-slow) ease-standard',
                            up && 'scale-x-60 scale-y-80 opacity-50'
                        )}
                    />
                    <span className="truncate">{name}</span>
                </span>
            </button>
        </div>
    )
}
