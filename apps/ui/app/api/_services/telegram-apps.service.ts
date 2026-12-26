import 'server-only'
import { randomBytes } from 'node:crypto'
import { markWorkToolConnected } from '@/app/api/_services/getting-started.service'
import { agentKindPolicy, reportBestEffortFailure } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { AuthorizationError, requireWorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { AppActionError, assertCanConnect, claimLoginAttempt, openConnection, readSlotClaim, takeSlot } from '@/app/api/_services/apps.service'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { syncAppConnector, unbindConnection } from '@/lib/apps/bindings'
import { updateConnection } from '@/lib/apps/connections'
import { TelegramApiError, deleteWebhook, getMe, setMyName, setWebhook, tokenIn, type TelegramBotUser } from '@/lib/apps/telegram/client'
import { TELEGRAM_APP_SLUG, removeTelegramBot, sealBotToken, telegramWebhookUrl } from '@/lib/apps/telegram/connections'
import { workspaceBrand } from '@/lib/brand/workspace'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { installService } from './services.service'

type Client = SupabaseClient<Database>
type BindingInsert = Database['public']['Tables']['app_connection_agents']['Insert']

const SLUG = TELEGRAM_APP_SLUG
const SERVICE_SLUG = 'telegram-pro'

type CoworkerConnection = { id: string; status: string; provider_account_id: string | null }

async function coworkerConnection(supabase: Client, workspaceId: number, agentId: string): Promise<CoworkerConnection | null> {
    const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agentId, app_slug: SLUG })
    if (!bindings?.length) return null
    const { data: rows } = await selectMany(supabase, 'app_connections', ['id', 'status', 'provider_account_id'] as const, { id: bindings.map(binding => binding.connection_id), workspace_id: workspaceId, status: { neq: 'deleted' } }, { column: 'created_at', ascending: false }, 1)
    return rows?.[0] ?? null
}

async function botOf(pasted: string): Promise<{ token: string; bot: TelegramBotUser & { username: string } }> {
    const token = tokenIn(pasted)
    if (!token) throw new AppActionError('refused', 'telegramTokenRefused')
    let bot: TelegramBotUser
    try {
        bot = await getMe(token)
    } catch (err) {
        if (err instanceof TelegramApiError) throw new AppActionError('refused', 'telegramTokenRefused')
        throw err
    }
    if (!bot.is_bot || !bot.username) throw new AppActionError('refused', 'telegramTokenRefused')
    return { token, bot: { ...bot, username: bot.username } }
}

// One bot answers for one coworker: Telegram sends its updates to a single webhook.
async function assertBotFree(supabase: Client, botId: string, keepConnectionId: string | null): Promise<void> {
    const { data } = await selectMany(supabase, 'app_connections', ['id'] as const, { app_slug: SLUG, provider_account_id: botId, status: { neq: 'deleted' } })
    if ((data ?? []).some(row => row.id !== keepConnectionId)) throw new AppActionError('duplicate', 'telegramBotTaken')
}

export type AddToTelegramOutcome = { connectionId: string; username: string; trialEndsAt: string | null }

/**
 * Gives the coworker the bot whose token was pasted from @BotFather: the token is checked with
 * Telegram, the bot's updates pointed at the hub, its display name set to the coworker's. A coworker
 * whose bot stopped answering (token revoked) takes a new token the same way, on the same row and slot.
 */
export async function addCoworkerToTelegram(agentId: string, pastedToken: string): Promise<AddToTelegramOutcome> {
    const { agent: owned } = await assertPermissionOnAgent(agentId, 'apps.connect')
    // A Telegram chat is shared by everyone in it, which a conversation held per member is not.
    if (agentKindPolicy(owned.kind).conversations === 'per-member') throw new AppActionError('refused', 'telegramCoworkersOnly')
    const { workspace, userId, supabase } = await requireWorkspaceContext()
    const { data: coworker } = await selectMaybeSingle(supabase, 'agents', ['id', 'name'] as const, { id: owned.id })
    if (!coworker) throw new AuthorizationError('coworkerNotFound')

    const current = await coworkerConnection(supabase, workspace.id, coworker.id)
    if (current && current.status !== 'needs_reconnect') throw new AppActionError('duplicate', 'telegramAlreadyOnTelegram', { name: coworker.name })
    const reconnecting = !!current

    const slot = await readSlotClaim(supabase, workspace.id, SLUG)
    assertCanConnect(slot.state, SLUG)
    const allowance = reconnecting ? 'reconnect' : slot.allowance
    if (allowance === 'buy_slot') {
        // A client workspace never buys a slot: the organization that runs it gives them.
        if (slot.state.organization) throw new AppActionError('needs_slot', 'telegramSlotsTakenManaged', { organization: (await workspaceBrand(workspace.id)).name })
        throw new AppActionError('needs_slot', 'telegramSlotsTaken')
    }
    await claimLoginAttempt(supabase, workspace.id, SLUG)

    const { token, bot } = await botOf(pastedToken)
    const botId = String(bot.id)
    await assertBotFree(supabase, botId, current?.id ?? null)

    const connectionId = current?.id ?? (await openConnection(supabase, workspace.id, userId, SLUG))
    const secret = randomBytes(32).toString('hex')
    try {
        await updateConnection(supabase, connectionId, { label: `@${bot.username}`, provider_account_id: botId, provider_member_id: bot.username, provider_credentials: sealBotToken(token), provider_webhook_secret: secret })
        if (!current) {
            const { error } = await supabase.from('app_connection_agents').insert<BindingInsert>({ agent_id: coworker.id, app_slug: SLUG, connection_id: connectionId })
            if (error) throw new Error(error.message)
        }
        await setWebhook(token, await telegramWebhookUrl(workspace.id, connectionId), secret)
    } catch (err) {
        if (!current) await updateConnection(supabase, connectionId, { status: 'deleted', provider_account_id: null, provider_credentials: null })
        if (err instanceof TelegramApiError) {
            console.warn('[apps:telegram] Telegram refused the webhook', err.status, err.description)
            throw new AppActionError('refused', 'connectionFailedRetry')
        }
        // The unique index on an app's account: another coworker took the bot between the check and the write.
        if (err instanceof Error && /app_connections_provider_account_idx/.test(err.message)) throw new AppActionError('duplicate', 'telegramBotTaken')
        throw err
    }

    let trialEndsAt: string | null = null
    if (!reconnecting) {
        try {
            trialEndsAt = await takeSlot(supabase, SLUG, slot, connectionId, botId)
        } catch (err) {
            await deleteWebhook(token).catch(err => reportBestEffortFailure(err, 'telegram webhook not deleted'))
            await updateConnection(supabase, connectionId, { status: 'deleted', provider_account_id: null, provider_credentials: null })
            throw err
        }
    }

    await updateConnection(supabase, connectionId, { status: 'connected', connected_by: userId, pause_reason: null, paused_until: null })
    await setMyName(token, coworker.name).catch(err => reportBestEffortFailure(err, 'telegram bot name left as it was'))
    await installService(coworker.id, SERVICE_SLUG, {}, undefined, { kind: 'workspace', workspaceId: workspace.id }).catch(err => console.warn('[apps:telegram] the Telegram Pro service was not installed', err))
    await syncAppConnector(supabase, coworker.id, SLUG).catch(err => console.warn('[apps:telegram] connector left as it was', err))
    markWorkToolConnected(workspace.id)
    await reportWorkspaceEvent(supabase, workspace.id, 'app_connected', { workspace_id: workspace.id, app: SLUG, allowance, reconnect: reconnecting })
    if (trialEndsAt) await reportWorkspaceEvent(supabase, workspace.id, 'app_trial_started', { app: SLUG })
    return { connectionId, username: bot.username, trialEndsAt }
}

/**
 * Takes the coworker off Telegram: the bot's webhook deleted, its row deleted here and its slot freed
 * for another coworker (it stays on the bill until removed from Billing, as for any app). The bot stays
 * the person's in @BotFather. When Telegram cannot be reached now, the daily task deletes the webhook.
 */
export async function removeCoworkerFromTelegram(connectionId: string): Promise<void> {
    const { workspace, supabase } = await requireWorkspaceContext()
    const { data: row } = await selectMaybeSingle(supabase, 'app_connections', ['id', 'status', 'provider_credentials'] as const, { id: connectionId, workspace_id: workspace.id, app_slug: SLUG })
    if (!row || row.status === 'deleted') throw new AuthorizationError('accountNotFound')
    await updateConnection(supabase, row.id, { status: 'deleted', pause_reason: null, paused_until: null })
    await unbindConnection(supabase, workspace.id, row.id, SLUG)
    await removeTelegramBot(supabase, row).catch(err => console.warn('[apps:telegram] the webhook stays until the daily task', err instanceof Error ? err.message : err))
}
