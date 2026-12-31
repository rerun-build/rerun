'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { useNeedsPlanToConnect } from '@/components/connections/NoPlanNotice'
import type { SettingsEntry, SettingsGroup } from '@/components/settings/settings-entry'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useCan } from '@/hooks/useCan'
import { useCanRefer } from '@/hooks/useCanRefer'
import { AlertTriangle, BarChart3Icon, BellIcon, CreditCardIcon, KeyIcon, LockKeyholeIcon, MailIcon, MonitorIcon, PictureInPicture2Icon, PuzzleIcon, ScrollTextIcon, ServerIcon, Settings2Icon, ShieldCheck, UserCogIcon, SunMoonIcon, UserPlus, UserRoundIcon, UsersIcon, WebhookIcon } from '@/lib/icons'
import { desktopShell } from '@/lib/desktop-shell/client'
import { settingsScopeOf, type SettingsPage } from '@/lib/settings/panels'
import { useBillingStore } from '@/stores/billing.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { BILLING_ENABLED, isWorkspaceApiEntitled } from '@rerun/cloud/billing'
import { isWhiteLabel } from '@rerun/contracts'
import { useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

type EntryText = 'general' | 'addons' | 'privacy' | 'members' | 'roles' | 'billing' | 'usage' | 'storage' | 'apiKeys' | 'webhooks' | 'auditLog' | 'profile' | 'invite' | 'security' | 'coworkerNotifications' | 'alerts' | 'emails' | 'preferences' | 'desktopApp' | 'thisComputer'

type EntryExtra = Pick<SettingsEntry, 'disabledReason' | 'action'> & Partial<Pick<SettingsEntry, 'description'>>

// The entries follow what the workspace menu used to offer, under the same conditions: an entry the
// workspace cannot have is left out, one the person may not use is shown greyed with its reason.
// Brain, the Vault, the AI providers and the Computers stay in the workspace menu: they are what the
// coworkers work with, not settings. What the computer the app runs on lends is one: it holds in every
// workspace the computer is linked to. One flat list per side under group titles, never a page holding
// a list of its own pages.
export function useSettingsEntries(): SettingsEntry[] {
    const t = useTranslations('layout.settings.entries')
    const menu = useTranslations('layout.workspaceMenu')
    const tManaged = useTranslations('managed.paused')
    const { workspace } = useSession()
    const tErrors = useTranslations('errors')
    const allowed = { settings: useCan('workspace.settings'), billing: useCan('workspace.billing'), apiKeys: useCan('workspace.developers'), auditLog: useCan('workspace.audit') }
    const readsUsage = useCan('workspace.usage')
    const features = useWorkspaceFeatures()
    const manager = useWorkspaceManager()
    const needsPlan = useNeedsPlanToConnect()
    const openBilling = useBillingStore(s => s.openBilling)
    const closeSettings = useSettingsStore(s => s.setOpen)
    const whiteLabel = isWhiteLabel(useBrand())
    const canRefer = useCanRefer()
    const hasDesktopSettings = useClientValue(() => desktopShell('settings') !== null, false)
    const lendsThisComputer = useClientValue(() => desktopShell('remoteComputer') !== null, false)

    const noWorkspace = !workspace
    const managed = manager !== null
    const apiEntitled = workspace ? isWorkspaceApiEntitled(workspace) : false
    const needsPlanReason = manager ? tManaged('reason', { manager: manager.name }) : menu('needsPlan')
    const adminOnly = (key: keyof typeof allowed) => (allowed[key] ? undefined : menu(`adminOnly.${key}`))

    const entry = (id: SettingsPage, group: SettingsGroup, icon: SettingsEntry['icon'], key: EntryText, extra?: EntryExtra): SettingsEntry => ({ id, scope: settingsScopeOf(id), group, icon, label: t(`${key}.label`), description: t(`${key}.description`), ...extra })

    // A managed workspace pays its organization, on the page the organization names.
    const billingUrl = features.billing ? manager?.billingUrl : undefined
    const billingLink = billingUrl
        ? () => {
              closeSettings(false)
              window.open(billingUrl, '_blank', 'noopener,noreferrer')
          }
        : undefined
    const billingPage = features.billing && BILLING_ENABLED && !managed && !noWorkspace

    // A workspace without API access is offered the plan that has it, from the same entries.
    const developers = (page: 'api_keys' | 'webhooks'): EntryExtra => ({
        disabledReason: adminOnly('apiKeys') ?? (managed && !apiEntitled ? needsPlanReason : undefined),
        action: apiEntitled ? undefined : () => openBilling(undefined, page),
    })

    const workspaceEntries: (SettingsEntry | false)[] = [
        !noWorkspace && entry('general', 'workspace', Settings2Icon, 'general', { disabledReason: adminOnly('settings') }),
        !noWorkspace && entry('addons', 'workspace', PuzzleIcon, 'addons', { disabledReason: needsPlan ? needsPlanReason : undefined }),
        !noWorkspace && entry('privacy', 'workspace', LockKeyholeIcon, 'privacy', { disabledReason: adminOnly('settings') }),
        !noWorkspace && entry('storage', 'workspace', ServerIcon, 'storage'),
        !noWorkspace && entry('members', 'team', UsersIcon, 'members'),
        !noWorkspace && entry('roles', 'team', UserCogIcon, 'roles'),
        (!!billingLink || billingPage) && entry('billing', 'plan', CreditCardIcon, 'billing', { disabledReason: adminOnly('billing'), action: billingLink, ...(features.credits ? {} : { description: t('billing.descriptionNoCredits') }) }),
        features.usage && entry('usage', 'plan', BarChart3Icon, 'usage', { disabledReason: needsPlan ? needsPlanReason : readsUsage ? undefined : tErrors('missingPermission') }),
        features.apiKeys && entry('api_keys', 'developers', KeyIcon, 'apiKeys', developers('api_keys')),
        features.webhooks && entry('webhooks', 'developers', WebhookIcon, 'webhooks', developers('webhooks')),
        entry('coworker_notifications', 'activity', BellIcon, 'coworkerNotifications'),
        entry('alerts', 'activity', AlertTriangle, 'alerts'),
        features.auditLog && entry('audit_log', 'activity', ScrollTextIcon, 'auditLog', { disabledReason: adminOnly('auditLog') ?? (needsPlan ? needsPlanReason : undefined) }),
    ]

    const accountEntries: (SettingsEntry | false)[] = [
        entry('profile', 'account', UserRoundIcon, 'profile'),
        // The months come off the workspace's invoices: whoever manages its billing invites.
        canRefer && entry('invite', 'account', UserPlus, 'invite', { disabledReason: adminOnly('billing') }),
        entry('security', 'account', ShieldCheck, 'security'),
        // The emails of the account are the same in every workspace, unlike the notifications. An
        // organization's clients get neither Rerun's news nor its billing notices.
        !whiteLabel && entry('emails', 'account', MailIcon, 'emails'),
        entry('preferences', 'account', SunMoonIcon, 'preferences'),
        hasDesktopSettings && entry('desktop_app', 'account', PictureInPicture2Icon, 'desktopApp'),
        lendsThisComputer && entry('this_computer', 'account', MonitorIcon, 'thisComputer'),
    ]

    return [...workspaceEntries, ...accountEntries].filter(item => item !== false)
}
