'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { RefObject } from 'react'

import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { CONSOLE_HOME } from '@/ee/lib/organizations/console-routes'
import { ORGANIZATION_NAME_MAX } from '@/ee/lib/organizations/names'
import { ORGANIZATION_KINDS, type OrganizationKind } from '@/ee/lib/organizations/signup-answers'
import { BriefcaseIcon, EllipsisIcon, UserIcon, UsersIcon } from '@/lib/icons'

import type { NameProblem } from './name-problem'
import { StepChoices, StepHeading, StepNote } from './StepParts'

const KIND_ICONS = { agency: UsersIcon, freelancer: UserIcon, consultant: BriefcaseIcon, other: EllipsisIcon } as const

type OrganizationStepProps = {
    nameRef: RefObject<HTMLInputElement | null>
    name: string
    onName: (name: string) => void
    onNameLeft: () => void
    problem: NameProblem | null
    kind: OrganizationKind | null
    onKind: (kind: OrganizationKind) => void
    // Continue was pressed: what is missing is said too.
    pressed: boolean
    otherTeam: string | null
}

export function OrganizationStep({ nameRef, name, onName, onNameLeft, problem, kind, onKind, pressed, otherTeam }: OrganizationStepProps) {
    const t = useTranslations('organization.start')
    const note = problem && (pressed || problem.kind !== 'missing') ? noteOf(problem, t) : null
    return (
        <>
            <StepHeading title={t('organization.title')} lead={t('lead')} />
            {otherTeam && (
                <p className="text-sm text-pretty text-muted-foreground">
                    {t('organization.otherTeam', { name: otherTeam })}{' '}
                    <Link href={CONSOLE_HOME} className="text-foreground underline underline-offset-4">
                        {t('organization.openOther', { name: otherTeam })}
                    </Link>
                </p>
            )}
            <Field label={t('name')} htmlFor="white-label-name">
                <Input ref={nameRef} id="white-label-name" autoFocus autoComplete="organization" aria-invalid={!!note} aria-describedby={note ? 'white-label-name-note' : undefined} placeholder={t('namePlaceholder')} value={name} onChange={event => onName(event.target.value)} onBlur={onNameLeft} />
                <StepNote id="white-label-name-note" note={note} />
            </Field>
            <div className="space-y-2">
                <p className="text-sm font-medium">{t('organization.kind')}</p>
                <StepChoices label={t('organization.kind')} value={kind} onChange={onKind} choices={ORGANIZATION_KINDS.map(value => ({ value, label: t(`organization.kinds.${value}`), icon: KIND_ICONS[value], muted: true }))} />
                <StepNote note={pressed && !kind ? t('organization.kindMissing') : null} />
            </div>
        </>
    )
}

function noteOf(problem: NameProblem, t: ReturnType<typeof useTranslations<'organization.start'>>): string {
    switch (problem.kind) {
        case 'missing':
            return t('nameMissing')
        case 'tooLong':
            return t('nameTooLong', { max: ORGANIZATION_NAME_MAX, length: problem.length })
        case 'characters':
            return t('nameCharacters', { characters: problem.characters })
        case 'invalid':
            return t('nameInvalid', { max: ORGANIZATION_NAME_MAX })
    }
}
