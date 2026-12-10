'use client'

import { Trash2 } from '@/lib/icons'
import { AgentCombobox } from '@/components/agent/AgentCombobox'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { SettingsPageTabs } from '@/components/settings/SettingsDialog'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { CoworkerNotificationSettings } from '@/components/notifications/settings/CoworkerNotificationSettings'
import { AccountEmails } from '@/components/notifications/settings/NotificationChannels'
import { RUN_ALERT_ICONS } from '@/components/notifications/settings/run-alerts'
import { RunAlertEditor } from '@/components/notifications/settings/RunAlertEditor'
import { RunAlertsLoadError, RunAlertsRuleList, RunAlertsSkeleton } from '@/components/notifications/settings/RunAlertsRuleList'
import { Button } from '@/components/ui/button'
import { PanelSteps } from '@/components/ui/panel-steps'
import { useNotificationPrefs } from '@/hooks/useNotificationPrefs'
import { useAlertEstimate, useRunAlerts } from '@/hooks/useRunAlerts'
import { upsertAlert } from '@/lib/notifications/run-alerts'
import { useBoardStore } from '@/stores/board.store'
import { useNotificationsStore } from '@/stores/notifications.store'
import { useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'
import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useForemanName } from '@/hooks/useForemanName'

type NotificationTab = 'coworkers' | 'alerts' | 'account'

const TAB_VALUES = ['coworkers', 'alerts', 'account'] as const satisfies readonly NotificationTab[]

// The Notifications page of the Settings dialog: what reaches this person, coworker by coworker, the
// alerts on runs, and the emails of their account.
export function NotificationsPage() {
    const t = useTranslations('dialogs.notifications')
    const ta = useTranslations('notifications.settings.alerts')
    const targetAgentId = useNotificationsStore(s => s.targetAgentId)
    const landing = useNotificationsStore(s => s.landing)
    const agents = useBoardStore(s => s.agents)
    const { prefs, update, setCoworkerRule } = useNotificationPrefs()
    const runAlerts = useRunAlerts()
    const [activeTab, setActiveTab] = useState<NotificationTab>(landing.tab)
    const [editingId, setEditingId] = useState<string | null>(landing.tab === 'alerts' ? landing.alertId : null)

    const tabs = TAB_VALUES.map(value => ({ value, label: t(`tabs.${value}`) }))
    // The Chief of Staff's rules are kept under the name the apps call it by, beside the board's coworkers.
    const foremanName = useTranslations('workspaceView.foreman')('name', useForemanName())
    const coworkers = useMemo(() => [{ id: FOREMAN_AGENT_ID, name: foremanName }, ...agents.map(agent => ({ id: agent.id, name: agent.name }))], [agents, foremanName])
    // The Chief of Staff's conversations are each member's own: an alert counts the board's coworkers.
    const alertCoworkers = useMemo(() => agents.map(agent => ({ id: agent.id, name: agent.name })), [agents])

    const alerts = runAlerts.alerts
    const editing = activeTab === 'alerts' ? alerts?.find(alert => alert.id === editingId) : undefined
    const estimate = useAlertEstimate(editing)
    const changeTab = (tab: NotificationTab) => {
        setActiveTab(tab)
        setEditingId(null)
    }

    useSettingsSubPage(
        editing
            ? {
                  key: `alert-${editing.id}`,
                  icon: RUN_ALERT_ICONS[editing.kind],
                  title: ta(`kinds.${editing.kind}.label`),
                  description: ta('editor.description'),
                  onBack: () => setEditingId(null),
                  backLabel: ta('editor.back'),
                  actions: (
                      <ConfirmDialog
                          title={ta('editor.confirmTitle')}
                          description={ta('editor.confirmDescription')}
                          confirmLabel={ta('editor.delete')}
                          onConfirm={() => {
                              runAlerts.update((alerts ?? []).filter(alert => alert.id !== editing.id))
                              setEditingId(null)
                          }}
                      >
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={ta('editor.delete')} className="text-muted-foreground hover:text-destructive">
                              <Trash2 />
                          </Button>
                      </ConfirmDialog>
                  ),
              }
            : { key: `tab-${activeTab}`, description: t(`descriptions.${activeTab}`) }
    )

    return (
        <>
            {!editing && <SettingsPageTabs tabs={tabs} tab={activeTab} onTabChange={changeTab} />}
            <PanelSteps stepKey={editing ? 'alert' : `tab-${activeTab}`} depth={editing ? 1 : 0}>
                <div className="px-4 py-5">
                    {activeTab === 'coworkers' && (
                        <CoworkerNotificationSettings
                            prefs={prefs}
                            coworkers={coworkers}
                            onUpdate={update}
                            onSetCoworkerRule={setCoworkerRule}
                            pinnedCoworkerId={targetAgentId}
                            renderPicker={({ exclude, onPick }) => <AgentCombobox value={undefined} onChange={onPick} exclude={exclude} placeholder={t('pickCoworker')} className="w-full" />}
                        />
                    )}

                    {activeTab === 'alerts' && editing && <RunAlertEditor alert={editing} coworkers={alertCoworkers} estimate={estimate} onChange={next => runAlerts.update(upsertAlert(alerts ?? [], next))} />}
                    {activeTab === 'alerts' && !editing && alerts && <RunAlertsRuleList alerts={alerts} coworkers={alertCoworkers} onChange={runAlerts.update} onEdit={setEditingId} fired={runAlerts.fired} />}
                    {activeTab === 'alerts' && !alerts && (runAlerts.loadFailed ? <RunAlertsLoadError onRetry={runAlerts.retry} /> : <RunAlertsSkeleton />)}

                    {activeTab === 'account' && <AccountEmails categories={prefs.categories} onChange={(category, value) => update({ categories: { [category]: value } })} />}
                </div>
            </PanelSteps>
        </>
    )
}
