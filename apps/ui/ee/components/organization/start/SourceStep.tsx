'use client'

import { brandIconFilter } from '@rerun/ui/brand-icon'
import { MOTION } from '@rerun/ui/motion'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'

import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ORGANIZATION_SOURCES, SOURCE_DETAIL_MAX, type OrganizationSource } from '@/ee/lib/organizations/signup-answers'
import { providerGlyph } from '@/lib/engine/provider-icons'
import { EllipsisIcon, UsersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { StepChoices, StepHeading, StepNote } from './StepParts'

type Glyph = ComponentType<{ className?: string }>

const logo = (src: string): Glyph =>
    function SourceLogo({ className }) {
        return <img src={src} alt="" className={cn('size-[1.125rem] object-contain', className)} style={{ filter: brandIconFilter(src) }} />
    }

const SOURCE_ICONS: Record<OrganizationSource, Glyph> = {
    reddit: logo('/services/reddit.svg'),
    youtube: logo('/services/youtube.svg'),
    x: logo('/services/x.svg?tone=dark'),
    linkedin: logo('/services/linkedin.svg'),
    tiktok: logo('/services/tiktok.svg?tone=dark'),
    meta: logo('/services/facebook.svg'),
    ai: providerGlyph('openai'),
    appsumo: logo('/services/appsumo.svg?tone=dark'),
    referral: UsersIcon,
    other: EllipsisIcon,
}

// The answers that take one more detail, never required.
const DETAILED = ['reddit', 'youtube', 'x', 'linkedin', 'tiktok', 'ai', 'other'] as const satisfies readonly OrganizationSource[]
type DetailedSource = (typeof DETAILED)[number]

const isDetailed = (source: OrganizationSource | null): source is DetailedSource => DETAILED.some(detailed => detailed === source)

export type SourceAnswer = { source: OrganizationSource | null; detail: string }

type SourceStepProps = { answer: SourceAnswer; onAnswer: (answer: SourceAnswer) => void; pressed: boolean }

export function SourceStep({ answer, onAnswer, pressed }: SourceStepProps) {
    const t = useTranslations('organization.start.source')
    const { source, detail } = answer
    const pick = (next: OrganizationSource) => onAnswer({ source: next, detail: next === source ? detail : '' })
    return (
        <>
            <StepHeading title={t('title')} lead={t('lead')} />
            <div className="space-y-2">
                <StepChoices label={t('title')} value={source} onChange={pick} choices={ORGANIZATION_SOURCES.map(value => ({ value, label: t(`options.${value}`), icon: SOURCE_ICONS[value], muted: value === 'referral' || value === 'other' }))} />
                <StepNote note={pressed && !source ? t('missing') : null} />
            </div>
            <AnimatedSize className="-mx-1 -mt-1" innerClassName="px-1 pt-1">
                <AnimatePresence mode="popLayout" initial={false}>
                    {isDetailed(source) && (
                        <motion.div key={source} {...MOTION.rise}>
                            <Field label={t(`detail.${source}`)} htmlFor="white-label-source-detail" optional>
                                <Input id="white-label-source-detail" maxLength={SOURCE_DETAIL_MAX} placeholder={source === 'other' ? t('otherPlaceholder') : undefined} value={detail} onChange={event => onAnswer({ source, detail: event.target.value })} />
                            </Field>
                        </motion.div>
                    )}
                </AnimatePresence>
            </AnimatedSize>
        </>
    )
}
