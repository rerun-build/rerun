'use client'

import { ApiKeysPage } from '@/components/dialogs/ApiKeysPage'
import { WebhooksPage } from '@/components/dialogs/webhooks/WebhooksPage'
import { AuditLogPage } from '@/components/audit/AuditLogPanel'
import { SecurityTab } from '@/components/account/SecurityTab'
import { CoworkerNotificationsPage, RunAlertsPage } from '@/components/notifications/settings/NotificationsPage'
import { AccountEmailsPage, AccountPreferencesPage, AccountProfilePage } from '@/components/settings/AccountSettingsPages'
import { SettingsDialog, firstOpenEntry, resolveEntry, type SettingsEntry } from '@/components/settings/SettingsDialog'
import { WorkspaceRolesPage } from '@/components/settings/roles/WorkspaceRolesPage'
import { isSettingsStep, SettingsSubPageProvider, type SettingsSubPage } from '@/components/settings/settings-sub-page'
import { useSettingsEntries } from '@/components/settings/useSettingsEntries'
import { WorkspaceGeneralPage } from '@/components/settings/WorkspaceGeneralPage'
import { WorkspacePrivacyPage } from '@/components/settings/WorkspacePrivacyPage'
import { WorkspaceMembersPage } from '@/components/settings/WorkspaceMembersPage'
import { UsagePage } from '@/components/usage/UsagePage'
import { StoragePageHost } from '@/components/storage/StoragePageHost'
import { accountLabel } from '@/lib/auth/placeholder-email'
import { readProfile } from '@/lib/auth/user-profile'
import type { SettingsPage } from '@/lib/settings/panels'
import { useBillingStore } from '@/stores/billing.store'
import { useSettingsStore } from '@/stores/settings.store'
import { BillingPage } from '@rerun/cloud/billing.client'
import { useSession } from '@/supabase/session/SessionProvider'
import { useIsMobile } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

// The one Settings dialog: the workspace's pages on one side, the person's on the other. Every
// caller opens it through the stores (`openWorkspacePanel`, `openAccount`, `openNotifications`), which
// name the page it lands on.
export function SettingsDialogHost({ workspaceName, fallbackIconUrl }: { workspaceName: string; fallbackIconUrl: string }) {
    const t = useTranslations('layout.workspaceMenu')
    const open = useSettingsStore(s => s.open)
    const page = useSettingsStore(s => s.page)
    const request = useSettingsStore(s => s.request)
    const setOpen = useSettingsStore(s => s.setOpen)
    const setPage = useSettingsStore(s => s.setPage)
    const { session, workspace, signOut } = useSession()
    const entries = useSettingsEntries()
    const compact = useIsMobile()
    const [subPage, setSubPage] = useState<SettingsSubPage | null>(null)
    // Bumped when the entry shown is chosen again from a step of its page: the page starts over on its
    // first screen.
    const [restart, setRestart] = useState(0)

    const requested = resolveEntry(entries, page)
    const active = requested && !requested.disabledReason && !requested.action ? requested.id : compact ? null : firstOpenEntry(entries).id

    const select = (id: string | null) => {
        const entry = resolveEntry(entries, id)
        if (entry && entry.id === active && isSettingsStep(subPage)) {
            // Reached from the list now: what a button elsewhere asked Billing to open is over.
            if (active === 'billing') useBillingStore.getState().setOpen(false)
            setRestart(count => count + 1)
        }
        setSubPage(null)
        if (entry?.action) return entry.action()
        setPage((entry?.id as SettingsPage | undefined) ?? null)
    }

    const authUser = session?.user
    const profile = authUser ? readProfile(authUser) : null
    const email = accountLabel(authUser?.email) ?? ''

    return (
        <SettingsDialog
            open={open}
            onOpenChange={next => {
                if (!next) setSubPage(null)
                setOpen(next)
            }}
            compact={compact}
            entries={entries}
            active={active}
            onSelect={select}
            workspace={{ name: workspaceName, imageUrl: workspace?.icon_url, fallbackImageUrl: fallbackIconUrl }}
            account={{ name: profile?.name || email || t('account'), detail: email, imageUrl: profile?.avatarUrl }}
            onSignOut={() => {
                setOpen(false)
                void signOut()
            }}
            subPage={subPage}
        >
            <SettingsSubPageProvider value={setSubPage}>{active && <SettingsPageContent key={`${request}:${restart}`} page={active} workspaceName={workspaceName} fallbackIconUrl={fallbackIconUrl} onClose={() => setOpen(false)} />}</SettingsSubPageProvider>
        </SettingsDialog>
    )
}

// Keyed on the request to open: asked again for a tab, a coworker or an alert, the page starts over on it.
function SettingsPageContent({ page, workspaceName, fallbackIconUrl, onClose }: { page: SettingsEntry['id']; workspaceName: string; fallbackIconUrl: string; onClose: () => void }) {
    switch (page) {
        case 'general':
            return <WorkspaceGeneralPage fallbackIconUrl={fallbackIconUrl} onClose={onClose} />
        case 'privacy':
            return <WorkspacePrivacyPage />
        case 'members':
            return <WorkspaceMembersPage />
        case 'roles':
            return <WorkspaceRolesPage />
        case 'billing':
            return <BillingPage />
        case 'usage':
            return <UsagePage />
        case 'storage':
            return <StoragePageHost />
        case 'api_keys':
            return <ApiKeysPage />
        case 'webhooks':
            return <WebhooksPage />
        case 'audit_log':
            return <AuditLogPage workspaceName={workspaceName} />
        case 'profile':
            return <AccountProfilePage />
        case 'security':
            return <SecurityTab />
        case 'coworker_notifications':
            return <CoworkerNotificationsPage />
        case 'alerts':
            return <RunAlertsPage />
        case 'emails':
            return <AccountEmailsPage />
        case 'preferences':
            return <AccountPreferencesPage />
        default:
            return null
    }
}
