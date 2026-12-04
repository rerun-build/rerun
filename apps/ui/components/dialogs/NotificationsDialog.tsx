'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { BellIcon, Trash2 } from '@/lib/icons'
import { AgentCombobox } from '@/components/agent/AgentCombobox'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DIALOG_TABS_CONTENT, DialogTabs } from '@/components/dialogs/DialogTabs'
import { CoworkerNotificationSettings } from '@/components/notifications/settings/CoworkerNotificationSettings'
import { AccountEmails } from '@/components/notifications/settings/NotificationChannels'
import { RUN_ALERT_ICONS } from '@/components/notifications/settings/run-alerts'
import { RunAlertEditor } from '@/components/notifications/settings/RunAlertEditor'
import { RunAlertsLoadError, RunAlertsRuleList, RunAlertsSkeleton } from '@/components/notifications/settings/RunAlertsRuleList'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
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

// The sheet's own safe-area padding is dropped by the p-0 of DIALOG_TABS_CONTENT, so the scrolling
// body carries it itself.
const TAB_BODY = 'flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-5 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]'

export function NotificationsDialog() {
    const open = useNotificationsStore(s => s.open)
    const setOpen = useNotificationsStore(s => s.setOpen)

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className={DIALOG_TABS_CONTENT}>
                <NotificationsDialogBody />
            </DialogContent>
        </Dialog>
    )
}

function NotificationsDialogBody() {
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

    const header = editing ? (
        <DialogHeaderBar
            icon={RUN_ALERT_ICONS[editing.kind]}
            title={ta(`kinds.${editing.kind}.label`)}
            description={ta('editor.description')}
            onBack={() => setEditingId(null)}
            backLabel={ta('editor.back')}
            page={{ key: 'alert', depth: 1 }}
            actions={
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
            }
        />
    ) : (
        <DialogHeaderBar icon={BellIcon} title={t('title')} description={t(`descriptions.${activeTab}`)} page={{ key: `tab-${activeTab}`, depth: 0 }} />
    )

    return (
        <DialogTabs tabs={tabs} tab={activeTab} onTabChange={changeTab} header={header}>
            <PanelSteps stepKey={editing ? 'alert' : `tab-${activeTab}`} depth={editing ? 1 : 0}>
                <div className={TAB_BODY}>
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
        </DialogTabs>
    )
}
