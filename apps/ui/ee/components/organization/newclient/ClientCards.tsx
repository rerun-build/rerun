'use client'

import type { WorkspaceRegion } from '@rerun/cloud/engines'
import { DEFAULT_AI_DATA, type AiProfile, type OpenRouterModel, type OrganizationModelKey } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { AiRegionChoice } from '@/components/settings/ai-data/AiDataPanel'
import { Button } from '@/components/ui/button'
import { CREDITS_DOCS, CreditsSummary } from '@/ee/components/layout/CreditsSummary'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { PlusIcon, SlidersHorizontalIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useHeldBy } from '../frame/WriteGuard'
import { AiProfileList } from '../models/AiProfileList'
import { WHITE_CARD } from '../page/ConsolePage'
import { RegionChoice } from '../RegionField'
import type { WriteBlock } from '../types'
import { ClientFields, type DraftProps } from './ClientFields'
import { CreditReserve } from './CreditReserve'

type CardProps = { title: string; line?: string; info?: ReactNode; aside?: ReactNode; children: ReactNode }

function Card({ title, line, info, aside, children }: CardProps) {
    return (
        <motion.section {...MOTION.rise} className={cn(WHITE_CARD, 'flex flex-col gap-5 rounded-[1.75rem] p-5 sm:p-7')}>
            <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 space-y-1">
                    <h2 className="flex items-center gap-1 text-base font-semibold tracking-[-0.015em]">
                        {title}
                        {info && <InfoHint about={title}>{info}</InfoHint>}
                    </h2>
                    {line && <p className="text-sm text-pretty text-muted-foreground">{line}</p>}
                </div>
                {aside}
            </header>
            {children}
        </motion.section>
    )
}

export function ClientStep(props: DraftProps & { checked: boolean }) {
    const t = useTranslations('organization.newClient.client')
    return (
        <Card title={t('title')}>
            <ClientFields {...props} />
        </Card>
    )
}

export function RegionsStep({ draft, regions, onChange }: DraftProps & { regions: WorkspaceRegion[] }) {
    const t = useTranslations('organization.newClient')
    const tCreate = useTranslations('organization.create')
    return (
        <>
            <Card title={t('aiRegion.title')} line={t('aiRegion.line')} info={t('aiRegion.info')}>
                <AiRegionChoice value={{ ...DEFAULT_AI_DATA, region: draft.aiRegion }} onChange={({ region }) => onChange({ aiRegion: region })} pickedStandsOut />
            </Card>
            {regions.length > 0 && (
                <Card title={t('region.title')} line={t('region.line')} info={t('region.info')}>
                    <RegionChoice regions={regions} value={draft.region} onChange={region => onChange({ region })} />
                    {draft.region === null && <p className="text-sm text-pretty text-muted-foreground">{tCreate('regionsFull')}</p>}
                </Card>
            )}
        </>
    )
}

export type AiStepProps = DraftProps & {
    profiles: AiProfile[]
    keys: OrganizationModelKey[]
    openRouterModels: OpenRouterModel[]
    // Whole credits.
    reserve: number
    creditsLocked: boolean
    // Of the profiles: a Member's client follows the default one.
    profileBlock: WriteBlock | null
    onNewProfile: () => void
    onEditProfile: (profile: AiProfile) => void
}

export function AiStep({ draft, profiles, keys, openRouterModels, reserve, creditsLocked, profileBlock, onNewProfile, onEditProfile, onChange }: AiStepProps) {
    const t = useTranslations('organization.newClient')
    const tDocs = useTranslations('billing.layout.meter.info')
    const { guard } = useHeldBy(profileBlock)
    const profile = profiles.find(({ id }) => id === draft.aiProfileId) ?? profiles.find(({ isDefault }) => isDefault)
    return (
        <>
            <Card
                title={t('profile.title')}
                line={t('profile.line')}
                info={t('profile.info')}
                aside={
                    <Button type="button" variant="outline" size="sm" onClick={guard(onNewProfile)}>
                        <PlusIcon />
                        {t('profile.new')}
                    </Button>
                }
            >
                <AiProfileList profiles={profiles} keys={keys} openRouterModels={openRouterModels} value={profile?.id ?? null} block={profileBlock} creditsLocked={creditsLocked} onChange={({ id }) => onChange({ aiProfileId: id })} onEdit={profileBlock ? undefined : onEditProfile} />
                <div>
                    <Button asChild variant="outline" size="sm">
                        <Link href={CONSOLE_SECTIONS.models!}>
                            <SlidersHorizontalIcon />
                            {t('profile.manage')}
                        </Link>
                    </Button>
                </div>
            </Card>
            <Card
                title={t('credits.title')}
                line={t('credits.line')}
                info={
                    <CreditsSummary>
                        <Button asChild variant="outline" size="sm">
                            <a href={CREDITS_DOCS} target="_blank" rel="noreferrer">
                                {tDocs('docs')}
                            </a>
                        </Button>
                    </CreditsSummary>
                }
            >
                <CreditReserve client={draft.name} credits={draft.credits} reserve={reserve} locked={creditsLocked} profile={profile} onChange={onChange} />
            </Card>
        </>
    )
}
