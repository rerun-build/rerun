'use client'

import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { type ReactNode, useEffect, useRef } from 'react'

import { XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

type WindowTab = { id: string; title: string; icon: ReactNode }

// The tabs in the bar of a floating window. The last one has no cross: the window's own closes it.
export function WindowTabs({ tabs, activeId, onSelect, onClose }: { tabs: WindowTab[]; activeId: string; onSelect: (id: string) => void; onClose: (id: string) => void }) {
    const t = useTranslations('agent.openChatsTabs')
    const list = useRef<HTMLDivElement>(null)
    useEffect(() => {
        // The whole tab, its close button included.
        list.current?.querySelector('[aria-selected="true"]')?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }, [activeId])

    return (
        <div ref={list} role="tablist" className="flex min-w-0 flex-1 items-center gap-1 scroll-pe-4 overflow-x-auto pe-4 ltr:mask-r-from-[calc(100%-1rem)] rtl:mask-l-from-[calc(100%-1rem)] [scrollbar-width:none]">
            <AnimatePresence initial={false} mode="popLayout">
                {tabs.map(tab => {
                    const active = tab.id === activeId
                    return (
                        <motion.div
                            key={tab.id}
                            layout="position"
                            {...MOTION.pop}
                            className={cn('group/tab flex h-8 shrink-0 items-center rounded-lg text-[0.8rem] transition-colors duration-(--motion-fast) ease-standard', active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
                        >
                            <button type="button" role="tab" aria-selected={active} title={tab.title} onClick={() => onSelect(tab.id)} className={cn('flex h-full items-center gap-1.5 ps-2', active ? 'pe-1' : 'pe-2')}>
                                {tab.icon}
                                <span className="max-w-32 truncate">{tab.title}</span>
                            </button>
                            {active && tabs.length > 1 && (
                                <button type="button" aria-label={t('closeTab', { title: tab.title })} onClick={() => onClose(tab.id)} className="me-1 flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                                    <XIcon className="size-3" />
                                </button>
                            )}
                        </motion.div>
                    )
                })}
            </AnimatePresence>
        </div>
    )
}
