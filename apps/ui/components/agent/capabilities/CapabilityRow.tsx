'use client'

import { PanelToggle } from '@/components/ui/panel-row'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { CapabilityInfo } from './CapabilityInfo'
import { SETTING_SPINNER, SettingsButton, SettingsList } from './CapabilitySettings'
import { Consequence } from './Consequence'
import type { Capability } from './types'

// One capability, one line: what it is for, or what it can do if it spends or can harm, and its switch.
// What it can be set to opens under it from the gear, as lines of the same kind.
export function CapabilityRow({ capability }: { capability: Capability }) {
    const t = useTranslations('agent.agentPanelTools')
    const { icon, label, blurb, consequence, on, pending, readsOnly, disabledReason, settings, onChange } = capability
    const [open, setOpen] = useState(false)
    return (
        <PanelToggle
            icon={icon}
            title={label}
            titleAside={<CapabilityInfo capability={capability} />}
            description={consequence ? <Consequence id={consequence} on={on} /> : blurb}
            checked={on}
            disabled={pending}
            disabledReason={disabledReason}
            onCheckedChange={onChange}
            expanded={open}
            trailing={
                <>
                    {pending && SETTING_SPINNER}
                    {readsOnly && (
                        <Badge size="xs" tone="cyan" glow={false} className="shrink-0">
                            {t('presets.readsOnly')}
                        </Badge>
                    )}
                    {on && settings.length > 0 && <SettingsButton capability={capability} open={open} onToggle={() => setOpen(!open)} />}
                </>
            }
        >
            {settings.length > 0 && <SettingsList capability={capability} />}
        </PanelToggle>
    )
}
