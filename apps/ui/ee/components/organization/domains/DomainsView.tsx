'use client'

import { track } from '@rerun/analytics/client'
import type { Brand } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage, TaskCard } from '../page/ConsolePage'
import type { ConsoleCoworkerEmail, ConsoleDomain, ConsoleEmailSending, ConsoleResult, WriteBlock } from '../types'
import { AddressScene } from './AddressScene'
import { DomainSetup } from './DomainSetup'
import { ExtraDomains } from './ExtraDomains'
import { leadingDomain, setupOf } from './setup-domain'

export type DomainsViewProps = {
    brand: Brand
    defaultHostname: string
    domains: ConsoleDomain[]
    pages: ConsoleDomain | null
    // The shared domain the pages go under until the organization has its own. Null: pages have no host.
    pagesDefaultHostname: string | null
    email: ConsoleEmailSending
    // The domain its coworkers' addresses are on. Null where coworkers have no address.
    coworkerEmail: ConsoleCoworkerEmail | null
    checkingId: string | null
    block: WriteBlock | null
    onAdd: (hostname: string) => Promise<ConsoleResult>
    // While its step of Getting started is still to do.
    onSkip?: () => void
    onCheck: (domain: ConsoleDomain) => void
    onRemove: (domain: ConsoleDomain) => void
    onAddPages: (hostname: string) => Promise<ConsoleResult>
    onSetEmail: (domain: string) => Promise<ConsoleResult>
    onCheckEmail: () => void
    onRemoveEmail: () => void
    onSetCoworkerEmail: (domain: string) => Promise<ConsoleResult>
    onCheckCoworkerEmail: () => void
    onRemoveCoworkerEmail: () => void
}

export function DomainsView({ brand, domains, block, ...props }: DomainsViewProps) {
    const t = useTranslations('organization.domains')
    const held = useHeldBy(block)
    const { defaultHostname, checkingId, onAdd, onSkip, onCheck, onRemove } = props
    const main = leadingDomain(domains)
    const stage = main && setupOf(main).stage
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            <TaskCard
                title={t('card')}
                info={
                    <InfoHint about={t('card')} onOpen={() => track('white_label_domains_info_opened', { block: 'app' })}>
                        {t('info', { hostname: defaultHostname })}
                    </InfoHint>
                }
                side={stage !== 'waiting' && <AddressScene brand={brand} address={main?.hostname ?? defaultHostname} status={stage === 'lost' ? 'fix' : 'live'} />}
            >
                <DomainSetup key={main?.id ?? 'new'} defaultHostname={defaultHostname} domain={main} checking={!!main && main.id === checkingId} held={held} onAdd={onAdd} onSkip={onSkip} onCheck={() => main && onCheck(main)} onRemove={() => main && onRemove(main)} />
            </TaskCard>
            <ExtraDomains {...props} held={held} others={main && domains.filter(domain => domain !== main)} />
        </ConsolePage>
    )
}

export function DomainsSkeleton() {
    const t = useTranslations('organization.domains')
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            <TaskCard title={t('card')} side={<Skeleton className="size-full flex-1 rounded-xl" />}>
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-10 w-full rounded-lg" />
                    <Skeleton className="h-12 w-full rounded-full" />
                </div>
            </TaskCard>
        </ConsolePage>
    )
}
