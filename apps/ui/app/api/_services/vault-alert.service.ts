import 'server-only'
import type { VaultItemSummary } from '@rerun/contracts'
import { pushNotification } from '@rerun/cloud/email'
import type { SupabaseClient } from '@supabase/supabase-js'

import { membersWithPermission } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import { alertHeadBannerByLocale, BANNER_WARM_BACKGROUND_MS } from '@/lib/email/board-banner'
import { ALERT_HEAD_APP_SLUG, type AlertHead } from '@/lib/og/alert-head'
import { EngineRequestError } from '@/lib/engine/client'
import { getVaultItem } from '@/lib/engine/vault-client'
import type { NoticeCopy } from '@/lib/notifications/notice-copy'
import type { NotificationRecipients } from '@/lib/notifications/routing'
import { VAULT_ENTRY_PARAM, VAULT_LOST_EVENT } from '@/lib/vault/alert'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { adminsToAlert, resolveAlert, sendAlert } from './admin-alert.service'
import { sendAccountSignedOutEmail } from './email.service'
import { findWorkspaceEngine } from './workspace-engine.service'
import { readMembersNotificationPrefs } from '@/app/api/_services/notification-prefs.service'

type Client = SupabaseClient<Database>
type NotificationInsert = Database['public']['Tables']['notifications']['Insert']

// Each admin gets one email a day at most about an app: whether its connection keeps falling and coming
// back (a token that expires each hour, an unsteady server), or one of its entries is left signed out
// while another of the same app is lost next.
const EMAIL_QUIET_MS = 24 * 60 * 60_000

const alertKey = (workspaceId: number, itemId: string) => `workspace:${workspaceId}:vault:${itemId}`
// The email names the app, not the entry: two entries of one app lost together make one email.
const emailKey = (workspaceId: number, app: string) => `workspace:${workspaceId}:vault-app:${app.trim().toLowerCase()}`

type AlertedEntry = Pick<VaultItemSummary, 'id' | 'name'>

/**
 * A connection of the Vault that worked stopped working: its sign-in was refused for good, or a test
 * found its server refusing it. The admins see it in the app and on their devices, and those away get
 * one email per app, until it works again and at most once a day. Never throws: the alert must not
 * undo what reported it.
 */
export async function alertLostVaultEntry(workspaceId: number, itemId: string): Promise<void> {
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        if (!engine) return
        const item = await getVaultItem(engine.conn, itemId).catch(err => {
            if (err instanceof EngineRequestError && err.status === 404) return null
            throw err
        })
        if (!item) return
        const supabase = createServiceRoleClient()
        const adminIds = await membersWithPermission(supabase, workspaceId, 'apps.manageShared')
        if (!adminIds.length) return
        await notifyAdmins(supabase, workspaceId, item, adminIds)
        await emailAdmins(supabase, workspaceId, item)
    } catch (err) {
        console.error('[vault] failed to alert about a lost connection', workspaceId, itemId, err)
    }
}

// A sign-in or a test that passes: the next loss is heard of again. Never throws, like the alert.
export async function closeVaultAlert(workspaceId: number, item: AlertedEntry): Promise<void> {
    try {
        await resolveAlert(createServiceRoleClient(), emailKey(workspaceId, item.name))
    } catch (err) {
        console.error('[vault] failed to close the alert of a connection', workspaceId, item.id, err)
    }
}

async function notifyAdmins(supabase: Client, workspaceId: number, item: VaultItemSummary, adminIds: string[]): Promise<void> {
    const copy: NoticeCopy = { key: 'vaultLost', values: { app: item.name } }
    const message = `${item.name} stopped working. Reconnect it in the Vault so your coworkers can use it again.`
    const recipients: NotificationRecipients = Object.fromEntries(adminIds.map(id => [id, 'workspace' as const]))
    const notifiedAt = new Date().toISOString()
    const { data: stored, error } = await supabase
        .from('notifications')
        .insert<NotificationInsert>({
            workspace_id: workspaceId,
            space_id: null,
            agent_id: null,
            engine_agent_id: null,
            event: VAULT_LOST_EVENT,
            kind: 'connector',
            message,
            metadata: { vaultItemId: item.id, app: item.name, notice: copy },
            recipients,
            notified_at: notifiedAt,
        })
        .select('id')
        .single()
    if (error || !stored) throw new Error(error?.message ?? 'notification not stored')

    const members = await readMembersNotificationPrefs(supabase, workspaceId, adminIds)
    await pushNotification(supabase, {
        workspaceId,
        agentId: null,
        agentName: item.name,
        conversationId: null,
        sourceKey: alertKey(workspaceId, item.id),
        notification: { event: 'agent.notification', kind: 'connector', agentId: '', message, metadata: { notice: copy }, timestamp: notifiedAt },
        recipients,
        members,
        notificationIds: Object.fromEntries(adminIds.map(id => [id, stored.id])),
    })
}

async function emailAdmins(supabase: Client, workspaceId: number, item: VaultItemSummary): Promise<void> {
    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['name'] as const, { id: workspaceId })
    if (!workspace) return
    const brand = await workspaceBrand(workspaceId)
    const alert = { workspaceId, permission: 'apps.manageShared' as const, key: emailKey(workspaceId, item.name), awayOnly: true, reopenAfterMs: EMAIL_QUIET_MS, quietForMs: EMAIL_QUIET_MS, brand }
    const adminIds = await adminsToAlert(supabase, alert)
    if (!adminIds.length) return
    const coworkers = await holders(supabase, workspaceId, item)
    const head: AlertHead = { subject: item.slug && ALERT_HEAD_APP_SLUG.test(item.slug) ? { app: item.slug } : null, state: 'signedOut' }
    const headFor = alertHeadBannerByLocale(head, { brand, workspaceId }, BANNER_WARM_BACKGROUND_MS)
    await sendAlert(supabase, alert, adminIds, async ({ to, locale, unsubscribeUrl }) =>
        sendAccountSignedOutEmail({
            to,
            kind: 'app',
            account: item.name,
            coworkers,
            workspaceName: workspace.name,
            reconnectUrl: `${brandAppUrl(brand)}/?${WORKSPACE_PARAM}=${workspaceId}&${VAULT_ENTRY_PARAM}=${encodeURIComponent(item.id)}`,
            headUrl: await headFor(locale),
            unsubscribeUrl,
            locale,
            brand,
        }),
    )
}

// The coworkers the entry is attached to. One shared with everyone names none: the email says "the
// coworkers that use it".
async function holders(supabase: Client, workspaceId: number, item: VaultItemSummary): Promise<string[]> {
    if (item.sharedWithAll || item.agentIds.length === 0) return []
    const { data } = await selectMany(supabase, 'agents', ['name'] as const, { workspace_id: workspaceId, engine_agent_id: item.agentIds, disabled_at: { isNull: true } })
    return (data ?? []).map(agent => agent.name.trim()).filter(Boolean)
}
