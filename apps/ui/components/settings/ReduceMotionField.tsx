'use client'

import { setReduceMotion, useAppReducedMotion, useSystemReducedMotion } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import { Field } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'

export function ReduceMotionField() {
    const t = useTranslations('account.display')
    const appReduces = useAppReducedMotion()
    const systemReduces = useSystemReducedMotion()
    return (
        <Field orientation="row" label={t('reduceMotion')} helperText={t('reduceMotionHint')} htmlFor="reduce-motion">
            <TooltipDisabledReason reason={systemReduces ? t('reduceMotionSystem') : undefined}>
                <Switch id="reduce-motion" checked={systemReduces || appReduces} disabled={systemReduces} onCheckedChange={setReduceMotion} />
            </TooltipDisabledReason>
        </Field>
    )
}
