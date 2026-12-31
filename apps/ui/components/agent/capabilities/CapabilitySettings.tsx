'use client'

import { ApproverSetting } from '@/components/agent/ApproverSetting'
import { BrowserAllowedSites } from '@/components/agent/BrowserAllowedSites'
import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { Loader2Icon, SettingsIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'

import type { Capability, CapabilitySetting } from './types'

type SettingsButtonProps = { capability: Capability; open: boolean; onToggle: () => void }

export const SETTING_SPINNER = <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />

export function SettingsButton({ capability, open, onToggle }: SettingsButtonProps) {
    const t = useTranslations('agent.agentPanelTools.config')
    return (
        <Button type="button" variant={open ? 'secondary' : 'ghost'} size="icon-sm" aria-expanded={open} aria-label={t('of', { capability: capability.label })} onClick={onToggle}>
            <SettingsIcon />
        </Button>
    )
}

export function SettingsList({ capability }: { capability: Capability }) {
    return (
        <PanelList className="bg-background/60">
            {capability.settings.map(setting => (
                <SettingRow key={setting.id} setting={setting} disabledReason={capability.disabledReason} />
            ))}
        </PanelList>
    )
}

function SettingRow({ setting, disabledReason }: { setting: CapabilitySetting; disabledReason?: string }) {
    if (setting.kind === 'sites') return <BrowserAllowedSites sites={setting.sites} disabledReason={disabledReason} onChange={setting.onChange} />
    if (setting.kind === 'approver') return <ApproverSetting members={setting.members} value={setting.value} stored={setting.stored} onChange={setting.onChange} disabledReason={disabledReason} />
    return <PanelToggle title={setting.label} checked={setting.checked} disabled={setting.pending} disabledReason={disabledReason} onCheckedChange={setting.onChange} trailing={setting.pending && SETTING_SPINNER} />
}
