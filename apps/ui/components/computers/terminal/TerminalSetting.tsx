'use client'

import { useTranslations } from 'next-intl'

import { PanelToggle } from '@/components/ui/panel-row'
import { TerminalIcon } from '@/lib/icons'

// Switched on only on the computer itself, like Screen control: a terminal runs anything its account can.
export function TerminalSetting({ enabled, onEnabledChange }: { enabled: boolean; onEnabledChange: (enabled: boolean) => void }) {
    const t = useTranslations('computers.thisComputer.terminal')
    return <PanelToggle icon={TerminalIcon} title={t('label')} description={t('hint')} checked={enabled} onCheckedChange={onEnabledChange} data-testid="computer-terminal" />
}
