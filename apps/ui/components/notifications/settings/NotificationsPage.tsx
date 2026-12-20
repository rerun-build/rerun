'use client'

import { AgentCombobox } from '@/components/agent/AgentCombobox'
import { CoworkerNotificationSettings } from '@/components/notifications/settings/CoworkerNotificationSettings'
import { RunAlertsLoadError, RunAlertsRuleList, RunAlertsSkeleton } from '@/components/notifications/settings/RunAlertsRuleList'
import { useNotificationPrefs } from '@/hooks/useNotificationPrefs'
import { useRunAlerts } from '@/hooks/useRunAlerts'
import { useBoardStore } from '@/stores/board.store'
import { useNotificationsStore } from '@/stores/notifications.store'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo, useState } from 'react'
import { useCoworkerOptions } from '@/hooks/useCoworkerOptions'

// What reaches this person in the workspace, coworker by coworker.
export function CoworkerNotificationsPage() {
    const t = useTranslations('dialogs.notifications')
    const targetAgentId = useNotificationsStore(s => s.targetAgentId)
    const { prefs, update, setCoworkerRule } = useNotificationPrefs()
    const coworkers = useCoworkerOptions()

    return (
        <div className="px-4 py-5">
            <CoworkerNotificationSettings
                prefs={prefs}
                coworkers={coworkers}
                onUpdate={update}
                onSetCoworkerRule={setCoworkerRule}
                pinnedCoworkerId={targetAgentId}
                renderPicker={({ exclude, onPick }) => <AgentCombobox value={undefined} onChange={onPick} exclude={exclude} placeholder={t('pickCoworker')} className="w-full" />}
            />
        </div>
    )
}

// The alerts on runs, each one set in place under its switch.
export function RunAlertsPage() {
    const agents = useBoardStore(s => s.agents)
    const runAlerts = useRunAlerts()
    // An alert that went off lands on its rule once.
    const [focusId] = useState(() => useNotificationsStore.getState().alertId)
    useEffect(() => {
        useNotificationsStore.setState({ alertId: null })
    }, [])

    // The Chief of Staff's conversations are each member's own: an alert counts the board's coworkers.
    const alertCoworkers = useMemo(() => agents.map(agent => ({ id: agent.id, name: agent.name })), [agents])
    const alerts = runAlerts.alerts

    return (
        <div className="px-4 py-5">
            {alerts && <RunAlertsRuleList alerts={alerts} coworkers={alertCoworkers} onChange={runAlerts.update} fired={runAlerts.fired} focusId={focusId} />}
            {!alerts && (runAlerts.loadFailed ? <RunAlertsLoadError onRetry={runAlerts.retry} /> : <RunAlertsSkeleton />)}
        </div>
    )
}
