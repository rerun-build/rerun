'use client'

import { readScheduleAction, readTriggerAction, type RunOriginRead } from '@/app/api/_actions/run-origin.actions'
import { useAgentTabAllowed } from '@/components/agent/agent-tabs'
import { useActionRead } from '@/hooks/useActionRead'
import { CalendarClockIcon, WebhookIcon } from '@/lib/icons'
import { useTriggerUrl } from '@/lib/triggers/use-trigger-url'
import { useBoardStore } from '@/stores/board.store'
import type { Trigger } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { TriggerOriginPopover } from './TriggerOriginPopover'
import { RoutineFacts, TriggerFacts, TriggerNameLink } from './TriggerOriginParts'

type RunOriginLinkProps = { agentId: string | undefined; kind: 'webhook' | 'routine'; slug: string; name: string }

// The name on a run's divider. It opens what started the run when the coworker is on the board and
// the reader may see that tab; it stays plain text otherwise (the onboarding demo, an agent off the board).
export function RunOriginLink({ agentId, kind, slug, name }: RunOriginLinkProps) {
    const tabAllowed = useAgentTabAllowed()
    const onBoard = useBoardStore(s => !!agentId && s.agents.some(agent => agent.id === agentId))
    if (!agentId || !onBoard || !tabAllowed(kind === 'webhook' ? 'triggers' : 'scheduled')) return <span className="min-w-0 truncate font-medium text-foreground">{name}</span>
    return kind === 'webhook' ? <WebhookOriginLink agentId={agentId} slug={slug} name={name} /> : <RoutineOriginLink agentId={agentId} slug={slug} name={name} />
}

// Read again on every opening, so the card shows the item as it is now, not as it was at the run; the
// last answer stays while it refreshes. A machine that does not answer is an error to retry, never a deletion.
function useReadOnOpen<T>(slug: string, read: () => Promise<RunOriginRead<T>>) {
    const [open, setOpen] = useState(false)
    const { data, error, retry } = useActionRead(open ? slug : null, async () => {
        const result = await read()
        if (result.status === 'unavailable') throw new Error('unavailable')
        return result.status === 'deleted' ? ('deleted' as const) : result.item
    })
    return { open, setOpen, data, error, retry }
}

function WebhookFacts({ agentId, trigger }: { agentId: string; trigger: Trigger }) {
    const url = useTriggerUrl(agentId, trigger.slug, trigger.token)
    return <TriggerFacts trigger={trigger} url={trigger.token ? url : ''} />
}

function WebhookOriginLink({ agentId, slug, name }: { agentId: string; slug: string; name: string }) {
    const t = useTranslations('chat.triggerOrigin')
    const { open, setOpen, data: trigger, error, retry } = useReadOnOpen(slug, () => readTriggerAction(agentId, slug))
    const origin = trigger === 'deleted' || !trigger ? trigger : { name: trigger.name, enabled: trigger.enabled, instruction: trigger.body, facts: <WebhookFacts agentId={agentId} trigger={trigger} /> }
    const openSettings = () => {
        setOpen(false)
        useBoardStore.getState().openAgentTrigger(agentId, slug)
    }

    return (
        <TriggerOriginPopover origin={origin} error={error} onRetry={retry} name={name} icon={WebhookIcon} openLabel={t('openInTriggers')} deleted={{ title: t('webhookDeleted'), description: t('webhookDeletedDescription') }} onOpenSettings={openSettings} open={open} onOpenChange={setOpen}>
            <TriggerNameLink name={name} />
        </TriggerOriginPopover>
    )
}

function RoutineOriginLink({ agentId, slug, name }: { agentId: string; slug: string; name: string }) {
    const t = useTranslations('chat.triggerOrigin')
    const { open, setOpen, data: schedule, error, retry } = useReadOnOpen(slug, () => readScheduleAction(agentId, slug))
    const origin = schedule === 'deleted' || !schedule ? schedule : { name: schedule.name, enabled: schedule.enabled, instruction: schedule.body, facts: <RoutineFacts schedule={schedule} /> }
    const openSettings = () => {
        setOpen(false)
        useBoardStore.getState().openAgentSchedule(agentId, slug)
    }

    return (
        <TriggerOriginPopover origin={origin} error={error} onRetry={retry} name={name} icon={CalendarClockIcon} openLabel={t('openInScheduled')} deleted={{ title: t('routineDeleted'), description: t('routineDeletedDescription') }} onOpenSettings={openSettings} open={open} onOpenChange={setOpen}>
            <TriggerNameLink name={name} />
        </TriggerOriginPopover>
    )
}
