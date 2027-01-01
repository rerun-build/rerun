'use client'

import { track } from '@rerun/analytics/client'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { Segmented } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { Search } from '../parts'
import type { ConsoleWorkspace } from '../types'
import { standingOf, type CreditStanding } from './standing'

type Filter = 'all' | CreditStanding

const FILTERS: Filter[] = ['all', 'needs', 'funded', 'ownAi']
const PAGE_SIZE = 12
export const CARD_GRID = 'grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 xl:grid-cols-3'

// `workspaces` come sorted, whoever needs credits first.
export function CreditCards({ workspaces, card }: { workspaces: ConsoleWorkspace[]; card: (workspace: ConsoleWorkspace) => ReactNode }) {
    const t = useTranslations('organization.credit')
    const [filter, setFilter] = useState<Filter>('all')
    const [query, setQuery] = useState('')
    const [limit, setLimit] = useState(PAGE_SIZE)
    const needle = query.trim().toLowerCase()
    const found = needle ? workspaces.filter(({ name }) => name.toLowerCase().includes(needle)) : workspaces
    const inFilter = (id: Filter) => (id === 'all' ? found : found.filter(workspace => standingOf(workspace) === id))
    const listed = inFilter(filter)

    const pickFilter = (next: Filter) => {
        track('console_credits_filtered', { filter: next })
        setFilter(next)
        setLimit(PAGE_SIZE)
    }

    return (
        <section aria-label={t('withClients')} className="flex flex-col gap-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
                    <Segmented
                        variant="compact"
                        label={t('filters.label')}
                        value={filter}
                        onChange={pickFilter}
                        options={FILTERS.map(id => {
                            const count = inFilter(id).length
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
            {listed.length === 0 ? (
                <p className="py-16 text-center text-sm break-words text-muted-foreground">{needle ? t('noMatch', { query: query.trim() }) : t('noneHere')}</p>
            ) : (
                <AnimatedList appearOnMount={false} className={CARD_GRID}>
                    {listed.slice(0, limit).map(workspace => (
                        <AnimatedListItem key={workspace.id}>{card(workspace)}</AnimatedListItem>
                    ))}
                </AnimatedList>
            )}
            {listed.length > limit && (
                <Button variant="outline" className="self-center" onClick={() => setLimit(current => current + PAGE_SIZE)}>
                    {t('loadMore')}
                </Button>
            )}
        </section>
    )
}
