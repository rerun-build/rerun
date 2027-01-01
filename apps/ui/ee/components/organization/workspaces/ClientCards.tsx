'use client'

import { track } from '@rerun/analytics/client'
import { AnimatedList, AnimatedListItem, MOTION } from '@rerun/ui/motion'
import { PANEL_CARD, Segmented } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { CARD_GRID } from '../credit/CreditCards'
import { Search } from '../parts'
import type { ConsoleWorkspace } from '../types'
import { byStanding, inFilter, type ClientFilter } from './standing'

const FILTERS: ClientFilter[] = ['all', 'needs', 'setup', 'live', 'archived']
const PAGE_SIZE = 12

export function ClientCards({ workspaces, card }: { workspaces: ConsoleWorkspace[]; card: (workspace: ConsoleWorkspace) => ReactNode }) {
    const t = useTranslations('organization.workspaces')
    const [filter, setFilter] = useState<ClientFilter>('all')
    const [query, setQuery] = useState('')
    const [limit, setLimit] = useState(PAGE_SIZE)
    const needle = query.trim().toLowerCase()
    const found = needle ? workspaces.filter(({ name }) => name.toLowerCase().includes(needle)) : workspaces
    const listed = byStanding(found.filter(workspace => inFilter(workspace, filter)))

    const pickFilter = (next: ClientFilter) => {
        track('console_workspaces_filtered', { filter: next })
        setFilter(next)
        setLimit(PAGE_SIZE)
    }

    return (
        <section aria-label={t('title')} className="flex flex-col gap-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
                    <Segmented
                        variant="compact"
                        label={t('filters.label')}
                        value={filter}
                        onChange={pickFilter}
                        options={FILTERS.map(id => {
                            const count = found.filter(workspace => inFilter(workspace, id)).length
                            return {
                                value: id,
                                label: t(`filters.${id}`),
                                content: (
                                    <>
                                        {t(`filters.${id}`)}
                                        <span className={cn('tabular-nums', id === 'needs' && count > 0 ? 'text-destructive' : 'opacity-60')}>{count}</span>
                                    </>
                                ),
                            }
                        })}
                    />
                </div>
                <Search label={t('search')} value={query} onChange={setQuery} className="w-full lg:w-64" />
            </div>
            {listed.length > 0 ? (
                <AnimatedList appearOnMount={false} className={CARD_GRID}>
                    {listed.slice(0, limit).map(workspace => (
                        <AnimatedListItem key={workspace.id}>{card(workspace)}</AnimatedListItem>
                    ))}
                </AnimatedList>
            ) : needle && found.length === 0 ? (
                <p className="py-16 text-center text-sm break-words text-muted-foreground">{t('noMatch', { query: query.trim() })}</p>
            ) : (
                <motion.div key={filter} {...MOTION.fade} className={cn(PANEL_CARD, 'flex flex-col items-center gap-1 px-6 py-12 text-center')}>
                    <p className="text-sm font-medium">{t(`filterEmpty.${filter}.title`)}</p>
                    <p className="max-w-sm text-xs text-pretty text-muted-foreground">{t(`filterEmpty.${filter}.line`)}</p>
                </motion.div>
            )}
            {listed.length > limit && (
                <Button variant="outline" className="self-center" onClick={() => setLimit(current => current + PAGE_SIZE)}>
                    {t('showMore')}
                </Button>
            )}
        </section>
    )
}
