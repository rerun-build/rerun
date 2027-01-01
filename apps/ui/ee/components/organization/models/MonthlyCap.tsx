'use client'

import { ORGANIZATION_MODEL_CAP_MAX_USD } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'

import type { WriteGuard } from '../frame/WriteGuard'
import type { ConsoleResult } from '../types'

const written = (capUsd: number | null) => (capUsd === null ? '' : String(capUsd))

// How much of the organization's keys one client may spend in a month, unless it has a cap of its own.
export function MonthlyCap({ capUsd, held, onSave }: { capUsd: number | null; held: WriteGuard; onSave: (capUsd: number | null) => Promise<ConsoleResult> }) {
    const t = useTranslations('organization.models.cap')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [value, setValue] = useState(written(capUsd))
    const [startedFrom, setStartedFrom] = useState(capUsd)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    if (startedFrom !== capUsd) {
        setStartedFrom(capUsd)
        setValue(written(capUsd))
    }

    const cap = value.trim() === '' ? null : Number(value)
    const invalid = cap !== null && !(cap > 0 && cap <= ORGANIZATION_MODEL_CAP_MAX_USD)
    const dirty = cap !== capUsd

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!dirty || invalid || saving) return
        setSaving(true)
        setError(null)
        const result = await onSave(cap)
        setSaving(false)
        if (!result.ok) setError(errorText(result))
    }

    return (
        <form onSubmit={event => void submit(event)}>
            <Field label={t('label')} htmlFor="organization-model-cap" helperText={t('helper')} error={invalid ? t('invalid') : (error ?? undefined)}>
                <span className="flex items-center gap-2">
                    <Input id="organization-model-cap" className="w-48" inputMode="decimal" autoComplete="off" placeholder={t('none')} value={value} aria-invalid={invalid} {...held.field} onChange={event => (setValue(event.target.value), setError(null))} />
                    <AnimatePresence initial={false}>
                        {dirty && !held.block && (
                            <motion.span key="save" {...MOTION.fade}>
                                <Button type="submit" variant="outline" loading={saving} disabled={invalid}>
                                    {tCommon('save')}
                                </Button>
                            </motion.span>
                        )}
                    </AnimatePresence>
                </span>
            </Field>
        </form>
    )
}
