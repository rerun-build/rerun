'use client'

import { GLIDE } from '@rerun/ui/motion'
import { Badge, CountPip, Glide, useScrollFade } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import type { ConsoleSection, OrganizationIdentity } from '../types'
import { RAIL_GROUPS } from './rail-groups'
import { AccountMenu, HelpMenu, OrganizationMenu, type RailViewer } from './RailMenus'

export type ConsoleNav = {
    organization: OrganizationIdentity
    // Null on Getting started, which its own card leads to.
    active: ConsoleSection | null
    // The sections it shows: the ones that have a page.
    hrefs: Partial<Record<ConsoleSection, string>>
    // Null while they are read.
    clients: number | null
    // The clients stopped for want of credits.
    outOfCredits: number
    // The agency may still buy its own apps.
    sellsApps?: boolean
    viewer: RailViewer | null
}

const SELECTION = 'console-rail-selection'

function RailRow({ href, selected, icon, label, meta }: { href: string; selected: boolean; icon: ReactNode; label: string; meta?: ReactNode }) {
    return (
        <Link
            href={href}
            data-glide-row={selected ? undefined : ''}
            aria-current={selected ? 'page' : undefined}
            className={cn('relative flex h-8 w-full items-center gap-2 rounded-md px-2 text-start text-sm transition-colors duration-(--motion-fast) ease-standard', selected ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
        >
            {selected && <motion.span layoutId={SELECTION} aria-hidden transition={GLIDE} className="absolute inset-0 rounded-md bg-shell-selected shadow-shell-selected" />}
            <span className="relative flex size-4 shrink-0 items-center justify-center">{icon}</span>
            <span className="relative min-w-0 flex-1 truncate">{label}</span>
            {meta && <span className="relative shrink-0">{meta}</span>}
        </Link>
    )
}

export function ConsoleRail({ organization, active, hrefs, clients, outOfCredits, sellsApps = false, viewer, top, corner, badge }: ConsoleNav & { top?: ReactNode; corner?: ReactNode; badge?: ReactNode }) {
    const t = useTranslations('organization')
    const [list, setList] = useState<HTMLElement | null>(null)
    const fade = useScrollFade(list)
    return (
        <div className="flex h-full min-h-0 w-full flex-col">
            <div className="flex h-12 shrink-0 items-center ps-2 pe-3">
                <OrganizationMenu organization={organization} viewer={viewer} />
            </div>
            {top && <div className="px-3 pt-2">{top}</div>}
            <nav ref={setList} aria-label={t('nav.label')} className="min-h-0 flex-1 overflow-y-auto" style={{ maskImage: fade, WebkitMaskImage: fade }}>
                {RAIL_GROUPS.map(group => (
                    <section key={group.id}>
                        <h2 className="flex items-baseline gap-1.5 pt-3 pe-3 pb-1.5 ps-5 text-sm font-medium">
                            {t(`nav.groups.${group.id}`)}
                            {group.id === 'clients' && (clients === null ? <Skeleton className="h-3 w-3 self-center rounded-sm" /> : <span className="text-xs font-normal text-muted-foreground tabular-nums">{clients}</span>)}
                        </h2>
                        <div className="relative space-y-0.5 px-3 pb-1">
                            <Glide className="bg-accent" />
                            {group.entries.map(({ id, icon: Icon }) => {
                                const href = hrefs[id]
                                const meta =
                                    id === 'credit' && outOfCredits > 0 ? (
                                        <CountPip count={outOfCredits} tone="error" />
                                    ) : (
                                        id === 'apps' &&
                                        sellsApps && (
                                            <Badge size="xs" tone="brand" glow={false}>
                                                {t('nav.upgrade')}
                                            </Badge>
                                        )
                                    )
                                return href && <RailRow key={id} href={href} selected={active === id} icon={<Icon className="size-4" />} label={t(`nav.${id}`)} meta={meta} />
                            })}
                        </div>
                    </section>
                ))}
            </nav>
            <div className="px-3 py-2">
                {corner}
                <div className="flex items-center gap-1">
                    <AccountMenu viewer={viewer} />
                    {badge}
                    <HelpMenu email={viewer?.email ?? null} />
                </div>
            </div>
        </div>
    )
}
