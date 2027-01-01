'use client'

import { MOTION } from '@rerun/ui/motion'
import { ScrollFade } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { ChevronLeftIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export const WHITE_CARD = 'rounded-2xl bg-background shadow-[0_1px_2px_rgb(0_0_0/0.04),0_10px_24px_-14px_rgb(0_0_0/0.18)] ring-1 ring-black/[0.03] dark:bg-muted/40 dark:ring-white/[0.06]'

export const PAGE_TITLE = 'text-4xl leading-[1.05] font-semibold tracking-[-0.035em] text-balance break-words sm:text-[2.75rem]'

// `always`: a page opened from a list keeps its way back at every width. Elsewhere it stands in for the rail, on a
// phone only.
export type PageBack = { label: string; href: string; always?: boolean }

type ConsolePageProps = { title: ReactNode; lead?: ReactNode; icon?: ReactNode; back?: PageBack; aside?: ReactNode; footer?: ReactNode; children: ReactNode }

// Every page of the console: its name large, one grey line, on the right what it reports and its main action.
export function ConsolePage({ title, lead, icon, back, aside, footer, children }: ConsolePageProps) {
    const heading = <h1 className={cn(PAGE_TITLE, 'min-w-0')}>{title}</h1>
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <ScrollFade className="min-h-0 flex-1">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:px-8 sm:py-12">
                    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 lg:flex-nowrap">
                        <div className="min-w-0 space-y-3 lg:flex-1">
                            {back && (
                                <Link href={back.href} className={cn('-ms-1 flex w-fit items-center gap-0.5 rounded-md px-1 text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:text-foreground', !back.always && 'md:hidden')}>
                                    <ChevronLeftIcon className="size-4" />
                                    {back.label}
                                </Link>
                            )}
                            {icon ? (
                                <div className="flex min-w-0 items-center gap-4">
                                    {icon}
                                    {heading}
                                </div>
                            ) : (
                                heading
                            )}
                            {lead && <div className="text-base text-pretty text-muted-foreground">{lead}</div>}
                        </div>
                        {aside}
                    </header>
                    {children}
                </div>
            </ScrollFade>
            {footer}
        </div>
    )
}

type TaskCardProps = { title: string; info?: ReactNode; line?: ReactNode; side?: ReactNode; sideClassName?: string; children: ReactNode }

// The task of a page: its fields on the left, what they change on the right, under them on a phone. Without `side`,
// one column.
export function TaskCard({ title, info, line, side, sideClassName, children }: TaskCardProps) {
    return (
        <motion.section {...MOTION.rise} className={cn(WHITE_CARD, 'grid grid-cols-[minmax(0,1fr)] overflow-hidden', side && 'lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]')}>
            <div className="flex flex-col gap-6 p-5 sm:p-7">
                <div className="space-y-1">
                    <h2 className="flex items-center gap-1 text-lg font-semibold tracking-[-0.02em]">
                        {title}
                        {info}
                    </h2>
                    {line && <p className="text-sm text-pretty text-muted-foreground">{line}</p>}
                </div>
                {children}
            </div>
            {side && <div className={cn('relative flex h-64 flex-col bg-muted/50 p-3 sm:h-80 lg:h-auto lg:min-h-96 lg:p-6', sideClassName)}>{side}</div>}
        </motion.section>
    )
}
