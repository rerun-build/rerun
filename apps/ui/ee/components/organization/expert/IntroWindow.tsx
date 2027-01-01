'use client'

import { useExpertLabels } from '@rerun/ui/experts'
import { badgeFromType } from '@rerun/ui/experts/options'
import { EXPERT_PROFILE_LIMITS } from '@rerun/ui/experts/profile'
import { Segmented } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { UserRoundIcon } from '@/lib/icons'

import { SquareLogo } from '../SquareLogo'
import { SectionWindow, type SectionProps } from './SectionWindow'

const AGENCY_TYPES = ['studio', 'freelancer'] as const

export function IntroWindow({ profile, save, ...frame }: SectionProps) {
    const t = useTranslations('organization.expert.intro')
    const tEmpty = useTranslations('organization.expert.empty')
    const labels = useExpertLabels()
    const [name, setName] = useState(profile.name)
    const [headline, setHeadline] = useState(profile.headline)
    const [location, setLocation] = useState(profile.location)
    // A profile Rerun's team wrote may be of a third kind, which stays until another is picked.
    const [type, setType] = useState(profile.type === 'expert' ? null : profile.type)
    const typed = { name: name.trim() || profile.name, headline: headline.trim(), location: location.trim(), ...(type && { type }) }
    return (
        <SectionWindow {...frame} icon={UserRoundIcon} title={t('title')} description={t('description')} ready={name.trim() !== ''} onSubmit={() => save(typed)}>
            <div className="flex flex-wrap items-center gap-3">
                <SquareLogo name={name || profile.name} iconUrl={profile.logoUrl} className="size-12 rounded-xl" />
                <div className="min-w-32 flex-1">
                    <p className="text-sm font-medium">{t('logo')}</p>
                    <p className="text-xs text-pretty text-muted-foreground">{profile.ownLogo ? t('ownLogoHint') : t('logoHint')}</p>
                </div>
                {profile.ownLogo ? (
                    <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={frame.saving} onClick={() => save({ ...typed, useOrganizationLogo: true })}>
                        {t('useBrandLogo')}
                    </Button>
                ) : (
                    <Button variant="outline" size="sm" className="rounded-full" asChild>
                        <Link href={CONSOLE_SECTIONS.brand!}>{t('openBrand')}</Link>
                    </Button>
                )}
            </div>
            <Field label={t('name')} htmlFor="expert-name">
                <Input id="expert-name" maxLength={EXPERT_PROFILE_LIMITS.name} value={name} onChange={event => setName(event.target.value)} />
            </Field>
            <Field label={t('headline')} htmlFor="expert-headline" helperText={t('headlineHint')}>
                <Input id="expert-headline" maxLength={EXPERT_PROFILE_LIMITS.headline} placeholder={tEmpty('headline')} value={headline} onChange={event => setHeadline(event.target.value)} />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
                <Field label={t('location')} optional htmlFor="expert-location">
                    <Input id="expert-location" maxLength={EXPERT_PROFILE_LIMITS.location} placeholder={t('locationPlaceholder')} value={location} onChange={event => setLocation(event.target.value)} />
                </Field>
                <Field label={t('type')}>
                    <Segmented label={t('type')} options={AGENCY_TYPES.map(value => ({ value, label: labels.badge(badgeFromType(value)) }))} value={type} onChange={setType} />
                </Field>
            </div>
        </SectionWindow>
    )
}
