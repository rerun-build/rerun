'use client'

import { setReduceMotion, useAppReducedMotion, useSystemReducedMotion } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import { PanelToggle } from '@/components/ui/panel-row'
import { Wind } from '@/lib/icons'

export function ReduceMotionField() {
    const t = useTranslations('account.display')
    const appReduces = useAppReducedMotion()
    const systemReduces = useSystemReducedMotion()
    return <PanelToggle icon={Wind} title={t('reduceMotion')} description={t('reduceMotionHint')} checked={systemReduces || appReduces} disabledReason={systemReduces ? t('reduceMotionSystem') : undefined} onCheckedChange={setReduceMotion} />
}
