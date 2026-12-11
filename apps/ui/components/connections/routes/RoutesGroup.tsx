'use client'

import { Group } from '@/components/connections/AiProvidersPanel'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { MAX_MODEL_ROUTES } from '@rerun/contracts'
import type { RoutesProps } from './RouteFields'
import { RoutesTree } from './RoutesTree'

export type RoutesGroupProps = RoutesProps & { enabled: boolean; onEnabledChange: (enabled: boolean) => void }

// The kinds of task a coworker on Smart routing tells apart, each with the model it runs on. It picks one per
// conversation, from its first message. Its switch off, the routes stay saved and every coworker runs on
// its own model as before.
export function RoutesGroup({ enabled, onEnabledChange, ...props }: RoutesGroupProps) {
    const t = useTranslations('connections.panel')
    const [openId, setOpenId] = useState<string | null>(null)
    const addDisabledReason = props.readOnlyReason ?? (props.routes.length >= MAX_MODEL_ROUTES ? t('routes.full', { max: MAX_MODEL_ROUTES }) : undefined)
    const toggle = (
        <TooltipDisabledReason reason={props.readOnlyReason}>
            <Switch checked={enabled} disabled={!!props.readOnlyReason} onCheckedChange={onEnabledChange} aria-label={t('routes.toggle')} />
        </TooltipDisabledReason>
    )
    return (
        <Group title={t('groups.routes')}>
            <RoutesTree {...props} openId={openId} onOpen={setOpenId} addDisabledReason={addDisabledReason} autoTrailing={toggle} collapsed={!enabled} />
        </Group>
    )
}
