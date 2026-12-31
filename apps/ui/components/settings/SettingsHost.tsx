'use client'

import { ApiKeysPage } from '@/components/dialogs/ApiKeysPage'
import { WebhooksPage } from '@/components/dialogs/webhooks/WebhooksPage'
import { AuditLogPage } from '@/components/audit/AuditLogPanel'
import { ThisComputerSection } from '@/components/computers/ThisComputer'
import { SecurityTab } from '@/components/account/SecurityTab'
import { CoworkerNotificationsPage, RunAlertsPage } from '@/components/notifications/settings/NotificationsPage'
import { AccountDesktopPage, AccountEmailsPage, AccountPreferencesPage, AccountProfilePage } from '@/components/settings/AccountSettingsPages'
import { firstOpenEntry, opensPage, resolveEntry, type SettingsEntry } from '@/components/settings/settings-entry'
import { WorkspaceRolesPage } from '@/components/settings/roles/WorkspaceRolesPage'
import { isSettingsStep, SettingsSubPageProvider, type SettingsSubPage } from '@/components/settings/settings-sub-page'
import { SettingsView } from '@/components/settings/SettingsView'
import { useSettingsUrl } from '@/components/settings/useSettingsUrl'
import { useSettingsEntries } from '@/components/settings/useSettingsEntries'
import { WorkspaceGeneralPage } from '@/components/settings/WorkspaceGeneralPage'
import { WorkspacePrivacyPage } from '@/components/settings/WorkspacePrivacyPage'
import { AddonsSettings } from '@/components/addons/AddonsSettings'
import { WorkspaceMembersPage } from '@/components/settings/WorkspaceMembersPage'
import { UsagePage } from '@/components/usage/UsagePage'
import { StoragePageHost } from '@/components/storage/StoragePageHost'
import { accountLabel } from '@/lib/auth/placeholder-email'
import { readProfile } from '@/lib/auth/user-profile'
import { useBillingStore } from '@/stores/billing.store'
import { useSettingsStore } from '@/stores/settings.store'
import { BillingPage, InvitePage } from '@rerun/cloud/billing.client'
import { useSession } from '@/supabase/session/SessionProvider'
import { useIsMobile } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

// Settings, as pages over the app: the workspace's side or the person's, read from the page asked
// for. Every caller opens it through the stores (`openWorkspacePanel`, `openAccount`,
// `openNotifications`), which name the page it lands on.
export function SettingsHost({ workspaceName, fallbackIconUrl }: { workspaceName: string; fallbackIconUrl: string }) {
    const t = useTranslations('layout.workspaceMenu')
    const open = useSettingsStore(s => s.open)
    const scope = useSettingsStore(s => s.scope)
    const page = useSettingsStore(s => s.page)
    const request = useSettingsStore(s => s.request)
    const setOpen = useSettingsStore(s => s.setOpen)
    const setPage = useSettingsStore(s => s.setPage)
    const { session, workspace, signOut } = useSession()
    const entries = useSettingsEntries().filter(entry => entry.scope === scope)
    const compact = useIsMobile()
    const [subPage, setSubPage] = useState<SettingsSubPage | null>(null)
    // Bumped when the entry shown is chosen again from a step of its page: the page starts over on its
    // first screen.
    const [restart, setRestart] = useState(0)

    const requested = resolveEntry(entries, page)
    const active = requested && opensPage(requested) ? requested : compact ? undefined : firstOpenEntry(entries)
    useSettingsUrl(open, active?.id ?? null, scope)

    const close = () => {
        setSubPage(null)
        setOpen(false)
    }

    const select = (entry: SettingsEntry | null) => {
        if (entry && entry.id === active?.id && isSettingsStep(subPage)) {
            // Reached from the list now: what a button elsewhere asked Billing to open is over.
            if (entry.id === 'billing') useBillingStore.getState().setOpen(false)
            setRestart(count => count + 1)
        }
        setSubPage(null)
        if (entry?.action) return entry.action()
        setPage(entry?.id ?? null)
    }

    const authUser = session?.user
    const profile = authUser ? readProfile(authUser) : null
    const email = accountLabel(authUser?.email) ?? ''
    const identity =
        scope === 'workspace'
            ? { name: workspaceName, imageUrl: workspace?.icon_url, fallbackImageUrl: fallbackIconUrl }
            : { name: profile?.name || email || t('account'), detail: email, imageUrl: profile?.avatarUrl }

    return (
        <SettingsView
            open={open}
            scope={scope}
            entries={entries}
            entry={active}
            onSelect={select}
            identity={identity}
            onClose={close}
            onSignOut={() => {
                close()
                void signOut()
            }}
            subPage={subPage}
        >
            <SettingsSubPageProvider value={setSubPage}>{active && <SettingsPageContent key={`${request}:${restart}`} page={active.id} workspaceName={workspaceName} fallbackIconUrl={fallbackIconUrl} onClose={close} />}</SettingsSubPageProvider>
        </SettingsView>
    )
}

// Keyed on the request to open: asked again for a tab, a coworker or an alert, the page starts over on it.
function SettingsPageContent({ page, workspaceName, fallbackIconUrl, onClose }: { page: SettingsEntry['id']; workspaceName: string; fallbackIconUrl: string; onClose: () => void }) {
    switch (page) {
        case 'general':
            return <WorkspaceGeneralPage fallbackIconUrl={fallbackIconUrl} onClose={onClose} />
        case 'privacy':
            return <WorkspacePrivacyPage />
        case 'addons':
            return <AddonsSettings />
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
        case 'invite':
            return <InvitePage />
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
        case 'desktop_app':
            return <AccountDesktopPage />
        case 'this_computer':
            return (
                <div className="px-4 py-5">
                    <ThisComputerSection />
                </div>
            )
        default:
            return null
    }
}
