'use client'

import { Gauge, PanelList, PanelRow, PanelSection, TooltipDisabledReason } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'

import { Button } from '@/components/ui/button'
import { EXPERT_DETAILS, missingExpertDetails, type ExpertDetail, type ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import { BlocksIcon, BriefcaseIcon, FileTextIcon, ImageIcon, Languages, PencilIcon, UserIcon } from '@/lib/icons'

import type { Press } from './profile-parts'

const ICONS: Record<ExpertDetail, ComponentType<{ className?: string }>> = { logo: UserIcon, cover: ImageIcon, headline: PencilIcon, bio: FileTextIcon, work: BriefcaseIcon, skills: BlocksIcon, languages: Languages }

type ProfileProgressProps = { profile: ExpertProfile; fill: (detail: ExpertDetail) => Press; onSubmit: Press }

function Submit({ missing, onSubmit }: { missing: number; onSubmit: Press }) {
    const t = useTranslations('organization.expert.strength')
    return (
        <TooltipDisabledReason reason={missing > 0 ? 'Fill in the missing details first' : undefined}>
            <Button size="sm" disabled={missing > 0} onClick={onSubmit}>
                {t('submit')}
            </Button>
        </TooltipDisabledReason>
    )
}

// What is left, a row each: a detail filled in leaves the list.
export function ProfileProgress({ profile, fill, onSubmit }: ProfileProgressProps) {
    const t = useTranslations('organization.expert')
    const missing = missingExpertDetails(profile)
    const total = EXPERT_DETAILS.length
    return (
        <PanelSection
            label={
                <span className="flex items-center gap-2">
                    <Gauge ratio={(total - missing.length) / total} complete={missing.length === 0} className="size-4" />
                    {missing.length > 0 ? `${missing.length} left to add` : t('strength.ready.title')}
                </span>
            }
            aside={<Submit missing={missing.length} onSubmit={onSubmit} />}
        >
            {missing.length > 0 && (
                <PanelList>
                    {missing.map(detail => (
                        <PanelRow
                            key={detail}
                            icon={ICONS[detail]}
                            title={t(`details.${detail}`)}
                            actions={
                                <Button variant="outline" size="sm" onClick={fill(detail)}>
                                    Add
                                </Button>
                            }
                        />
                    ))}
                </PanelList>
            )}
        </PanelSection>
    )
}
