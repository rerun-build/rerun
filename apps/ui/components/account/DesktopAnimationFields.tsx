'use client'

import { useDesktopSettings } from '@/components/account/useDesktopSettings'
import { PanelToggle } from '@/components/ui/panel-row'
import { LayersIcon, UnplugIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'

// What only the desktop app can do about animations, next to Reduce motion.
export function DesktopAnimationFields() {
    const t = useTranslations('desktopShell.settings')
    const { settings, change } = useDesktopSettings()
    if (!settings) return null
    return (
        <>
            {settings.reduceMotionOnBattery !== undefined && (
                <PanelToggle id="desktop-reduce-motion-on-battery" icon={UnplugIcon} title={t('reduceMotionOnBattery')} checked={settings.reduceMotionOnBattery} onCheckedChange={reduceMotionOnBattery => void change({ reduceMotionOnBattery })} />
            )}
            {settings.animateWhenUnfocused !== undefined && (
                <PanelToggle id="desktop-animate-when-unfocused" icon={LayersIcon} title={t('animateWhenUnfocused')} description={t('animateWhenUnfocusedHint')} checked={settings.animateWhenUnfocused} onCheckedChange={animateWhenUnfocused => void change({ animateWhenUnfocused })} />
            )}
        </>
    )
}
