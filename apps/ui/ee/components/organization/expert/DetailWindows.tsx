'use client'

import { useExpertLabels } from '@rerun/ui/experts'
import { BUDGET_OPTIONS, EXPERT_AVAILABILITIES, LANGUAGE_OPTIONS, SKILL_OPTIONS } from '@rerun/ui/experts/options'
import { EXPERT_PROFILE_LIMITS } from '@rerun/ui/experts/profile'
import { MultiSelect, SelectField } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Field } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { FileTextIcon, TagIcon, WalletIcon } from '@/lib/icons'

import { SectionWindow, type SectionProps } from './SectionWindow'

export function AboutWindow({ profile, save, ...frame }: SectionProps) {
    const t = useTranslations('organization.expert')
    const [bio, setBio] = useState(profile.bio)
    return (
        <SectionWindow {...frame} wide icon={FileTextIcon} title={t('about.title')} description={t('about.description')} onSubmit={() => save({ bio: bio.trim() })}>
            <Field label={t('about.title')} htmlFor="expert-bio" helperText={t('about.count', { count: bio.length, max: EXPERT_PROFILE_LIMITS.bio })}>
                <Textarea id="expert-bio" rows={9} maxLength={EXPERT_PROFILE_LIMITS.bio} placeholder={t('empty.about')} value={bio} onChange={event => setBio(event.target.value)} />
            </Field>
        </SectionWindow>
    )
}

export function SkillsWindow({ profile, save, ...frame }: SectionProps) {
    const t = useTranslations('organization.expert')
    const labels = useExpertLabels()
    const [skills, setSkills] = useState(profile.skills)
    const [languages, setLanguages] = useState(profile.languages)
    return (
        <SectionWindow {...frame} icon={TagIcon} title={t('skills.title')} description={t('skills.description')} onSubmit={() => save({ skills, languages })}>
            <MultiSelect label={t('sections.skills')} options={SKILL_OPTIONS} optionLabel={labels.skill} value={skills} onChange={setSkills} />
            <MultiSelect label={t('sections.languages')} options={LANGUAGE_OPTIONS} optionLabel={labels.language} value={languages} onChange={setLanguages} />
        </SectionWindow>
    )
}

export function TermsWindow({ profile, save, ...frame }: SectionProps) {
    const t = useTranslations('organization.expert')
    const labels = useExpertLabels()
    const known = profile.budget ?? ''
    const [budget, setBudget] = useState(known)
    const [availability, setAvailability] = useState(profile.availability)
    // The field knows its options by their words. Pressing the one picked hands back nothing, and keeps it.
    const pick = (label: string) => setAvailability(current => EXPERT_AVAILABILITIES.find(value => labels.availability(value) === label) ?? current)
    return (
        <SectionWindow {...frame} icon={WalletIcon} title={t('terms.title')} description={t('terms.description')} onSubmit={() => save({ availability, ...(budget !== known && { budget: BUDGET_OPTIONS.find(option => option === budget) ?? '' }) })}>
            <div className="grid gap-5 sm:grid-cols-2">
                <SelectField label={t('side.budget')} optional options={BUDGET_OPTIONS} value={budget} onChange={setBudget} />
                <SelectField label={t('side.availability')} options={EXPERT_AVAILABILITIES.map(labels.availability)} value={labels.availability(availability)} onChange={pick} />
            </div>
        </SectionWindow>
    )
}
