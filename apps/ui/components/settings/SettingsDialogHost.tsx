'use client'

import { ApiKeysPage } from '@/components/dialogs/ApiKeysPage'
import { WebhooksPage } from '@/components/dialogs/webhooks/WebhooksPage'
import { AuditLogPage } from '@/components/audit/AuditLogPanel'
import { SecurityTab } from '@/components/account/SecurityTab'
import { NotificationsPage } from '@/components/notifications/settings/NotificationsPage'
import { AccountPreferencesPage, AccountProfilePage } from '@/components/settings/AccountSettingsPages'
import { SettingsDialog, SettingsPageTabs, firstOpenEntry, type SettingsEntry } from '@/components/settings/SettingsDialog'
import { SettingsSubPageProvider, SettingsSubPageRelay, type SettingsSubPage } from '@/components/settings/settings-sub-page'
import { useSettingsEntries } from '@/components/settings/useSettingsEntries'
import { WorkspaceGeneralPage } from '@/components/settings/WorkspaceGeneralPage'
import { WorkspaceMembersPage } from '@/components/settings/WorkspaceMembersPage'
import { UsagePage } from '@/components/usage/UsagePage'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { accountLabel } from '@/lib/auth/placeholder-email'
import { readProfile } from '@/lib/auth/user-profile'
import type { SettingsPage } from '@/lib/settings/panels'
import { useSettingsStore } from '@/stores/settings.store'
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

    const requested = entries.find(entry => entry.id === page && !entry.disabledReason && !entry.action)
    const active = requested?.id ?? (compact ? null : firstOpenEntry(entries).id)

    const select = (id: string | null) => {
        const entry = entries.find(candidate => candidate.id === id)
        setSubPage(null)
        if (entry?.action) {
            setOpen(false)
            return entry.action()
        }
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
            <SettingsSubPageProvider value={setSubPage}>{active && <SettingsPageContent key={request} page={active} workspaceName={workspaceName} fallbackIconUrl={fallbackIconUrl} onClose={() => setOpen(false)} />}</SettingsSubPageProvider>
        </SettingsDialog>
    )
}

// Keyed on the request to open: asked again for a tab, a coworker or an alert, the page starts over on it.
function SettingsPageContent({ page, workspaceName, fallbackIconUrl, onClose }: { page: SettingsEntry['id']; workspaceName: string; fallbackIconUrl: string; onClose: () => void }) {
    switch (page) {
        case 'general':
            return <WorkspaceGeneralPage fallbackIconUrl={fallbackIconUrl} onClose={onClose} />
        case 'members':
            return <WorkspaceMembersPage />
        case 'usage':
            return <UsagePage />
        case 'developers':
            return <DevelopersPage />
        case 'audit_log':
            return <AuditLogPage workspaceName={workspaceName} />
        case 'profile':
            return <AccountProfilePage />
        case 'security':
            return <SecurityTab />
        case 'notifications':
            return <NotificationsPage />
        case 'preferences':
            return <AccountPreferencesPage />
        default:
            return null
    }
}

type DevelopersTab = 'api_keys' | 'webhooks'

// API keys and MCP, then the webhooks: the two ways an outside program talks to the workspace.
function DevelopersPage() {
    const t = useTranslations('layout.workspaceMenu')
    const features = useWorkspaceFeatures()
    const landingTab = useSettingsStore(s => s.landing.tab)
    const tabs = [features.apiKeys && { value: 'api_keys' as const, label: t('apiKeys') }, features.webhooks && { value: 'webhooks' as const, label: t('webhooks') }].filter(tab => tab !== false)
    const [tab, setTab] = useState<DevelopersTab>(() => tabs.find(candidate => candidate.value === landingTab)?.value ?? tabs[0]?.value ?? 'api_keys')
    const [inStep, setInStep] = useState(false)
    return (
        <>
            {tabs.length > 1 && !inStep && <SettingsPageTabs tabs={tabs} tab={tab} onTabChange={setTab} />}
            <SettingsSubPageRelay onStep={setInStep}>{tab === 'api_keys' ? <ApiKeysPage /> : <WebhooksPage />}</SettingsSubPageRelay>
        </>
    )
}
