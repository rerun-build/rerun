'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { useSupport } from '@/components/brand/useSupport'
import { Button } from '@/components/ui/button'
import { PanelRow } from '@/components/ui/panel-row'
import { HeadsetIcon } from '@/lib/icons'

// Writes to the support which app is asked for. Nothing to show where nobody answers.
export function ContactSupportButton({ name }: { name: string }) {
    const t = useTranslations('services.teamActivation')
    const support = useSupport()
    if (!support.available) return null
    return (
        <Button size="sm" className="shrink-0" onClick={() => support.send(t('message', { name }))}>
            <HeadsetIcon />
            {t('contact')}
        </Button>
    )
}

// What stands where the sign-in would be, for an app only the team turns on.
export function TeamActivationRow({ name }: { name: string }) {
    const t = useTranslations('services.teamActivation')
    return (
        <motion.div {...MOTION.rise}>
            <PanelRow icon={HeadsetIcon} title={t('title')} description={t('body', { name })} actions={<ContactSupportButton name={name} />} />
        </motion.div>
    )
}
