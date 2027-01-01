'use client'

import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import type { ExpertListing } from '@/ee/lib/organizations/expert-profile'
import { BadgeCheck, EyeIcon, EyeOffIcon, PencilIcon } from '@/lib/icons'

import type { Press } from './profile-parts'
import { SubmitButton } from './StrengthCard'

export function PreviewBar({ listing, submitting, onSubmit, onBack }: { listing: ExpertListing; submitting: boolean; onSubmit: Press; onBack: () => void }) {
    const t = useTranslations('organization.expert.preview')
    const live = listing === 'live'
    return (
        <section className="flex flex-col gap-3 rounded-2xl bg-muted/60 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
            <EyeIcon className="hidden size-4 shrink-0 text-muted-foreground sm:block" />
            <p className="min-w-0 flex-1 text-sm text-pretty text-muted-foreground sm:min-w-52">{t('line')}</p>
            <Badge size="sm" tone={live ? 'green' : 'neutral'} leading={live ? <BadgeCheck className="size-3.5" /> : <EyeOffIcon className="size-3.5" />} className="w-fit shrink-0">
                {live ? t('live') : t('hidden')}
            </Badge>
            <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" className="rounded-full" onClick={onBack}>
                    <PencilIcon className="size-3.5" />
                    {t('back')}
                </Button>
                {(listing === 'ready' || listing === 'off') && <SubmitButton size="sm" loading={submitting} onSubmit={onSubmit} />}
            </div>
        </section>
    )
}
