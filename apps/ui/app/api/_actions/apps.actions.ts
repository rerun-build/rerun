'use server'

import { CURRENCIES, FOREMAN_AGENT_ID, SLOT_APP_SLUGS, linkedinConnectRequestSchema, whatsappConnectRequestSchema, whatsappSenderRouteRequestSchema, whatsappUnlistedRouteSchema, type Currency, type SlotAppSlug, type TeamsSetup } from '@rerun/contracts'
import { z } from 'zod'
import { refuseManagedSession } from '@/app/api/_auth/managed-workspace'
import { assertPaidAppOffered } from '@/app/api/_services/paid-app-view.service'
import { requirePermission } from '@/app/api/_auth/permissions'
import {
    AppActionError,
    addAppSlot,
    removeAppSlot,
    settleSlotsCheckout,
    attachAgentToConnection,
    cancelAppConnect,
    connectLinkedin,
    connectWhatsapp,
    detachAgentFromConnection,
    getAgentAppAccounts,
    getAppsOverview,
    resendAppCode,
    setAgentWakeEvents,
    submitAppCheckpoint,
    type AddSlotOutcome,
} from '@/app/api/_services/apps.service'
import { addSenderRoute, getSenderRouting, getWhatsappChats, removeSenderRoute, setChatAccess, setSenderRouteAgent, setUnlistedRoute, type SenderRoutingView, type UnlistedRoute } from '@/app/api/_services/sender-routes.service'
import { MAX_ALLOWED_CHATS, MAX_KEYWORD_LENGTH, MAX_KEYWORDS, MESSAGE_TYPES, type WhatsappChatAccess } from '@/lib/apps/whatsapp/chat-access'
import type { WhatsappChat } from '@/lib/apps/whatsapp/inbox'
import { refreshTokenIn } from '@/lib/apps/slack/token-input'
import { addCoworkerToSlack, connectSlackWorkspace, getSlackWorkspace, removeCoworkerFromSlack, type AddToSlackOutcome, type SlackWorkspaceView } from '@/app/api/_services/slack-apps.service'
import { addCoworkerToTeams, disconnectTeams, getTeamsSetup } from '@/app/api/_services/teams-apps.service'
import { addCoworkerToTelegram, type AddToTelegramOutcome } from '@/app/api/_services/telegram-apps.service'
import { disconnectPaidAppAccount } from '@/app/api/_services/paid-app-disconnect.service'
import type { LinkupLinkCode } from '@/lib/apps/linkup/client'
import { APP_SLUGS, type AgentAppAccount, type AppSlug, type AppsOverview, type ConnectOutcome } from '@/lib/apps/types'
import { failure, failureOf, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'

type Result<T> = { ok: true; value: T } | (ActionFailure & { reason?: AppActionError['reason'] })

// A paid app moves money and logs into somebody's account: hiding the button is not enough, every
// action checks the app's flag on the server.
async function run<T>(slug: AppSlug, fallback: ErrorCode, body: () => Promise<T>): Promise<Result<T>> {
    try {
        await assertPaidAppOffered(appSlug.parse(slug))
        return { ok: true, value: await body() }
    } catch (err) {
        if (err instanceof AppActionError) return { ...failureOf(err), reason: err.reason }
        if (err instanceof z.ZodError) return failure('checkFields')
        console.error(`[apps] ${fallback}`, err)
        return failureOf(err, fallback)
    }
}

// Slots are billed and accounts are the workspace's: a role with the paid apps permission adds and links them, a coworker's
// binding to an account stays with whoever configures the coworker.
async function runWithPaidApps<T>(slug: AppSlug, fallback: ErrorCode, body: () => Promise<T>): Promise<Result<T>> {
    return run(slug, fallback, async () => {
        await requirePermission('apps.paid', 'adminOnlyPaidApps')
        return body()
    })
}

// A client workspace's accounts are given by its organization, from its console.
async function runBuyingSlots<T>(slug: SlotAppSlug, fallback: ErrorCode, body: (slug: SlotAppSlug) => Promise<T>): Promise<Result<T>> {
    return runWithPaidApps(slug, fallback, async () => {
        await refuseManagedSession()
        return body(slotAppSlug.parse(slug))
    })
}

const appSlug = z.enum(APP_SLUGS)
// Slots, the sign-in and its codes belong to the apps sold by the account: Slack and Telegram have none.
const slotAppSlug = z.enum(SLOT_APP_SLUGS)
const id = z.string().uuid()
// A coworker by its row, or the Chief of Staff by its address.
const agentRef = z.union([z.literal(FOREMAN_AGENT_ID), id])

export async function getAppsOverviewAction(slug: AppSlug): Promise<Result<AppsOverview>> {
    return run(slug, 'loadAppsFailed', () => getAppsOverview(slug))
}

// `requestId` is minted by the button, once per click: a retry of the same click is folded into one
// charge, a new click is a new slot.
export async function addAppSlotAction(slug: SlotAppSlug, requestId: string, currency: Currency): Promise<Result<AddSlotOutcome>> {
    return runBuyingSlots(slug, 'addSlotFailed', app => addAppSlot(app, id.parse(requestId), z.enum(CURRENCIES).parse(currency)))
}

export async function removeAppSlotAction(slug: SlotAppSlug): Promise<Result<void>> {
    return runBuyingSlots(slug, 'removeSlotFailed', app => removeAppSlot(app))
}

const checkoutSessionId = z.string().regex(/^cs_[A-Za-z0-9_]+$/)

export async function settleSlotsCheckoutAction(slug: SlotAppSlug, sessionId: string): Promise<Result<void>> {
    return runBuyingSlots(slug, 'addSlotFailed', () => settleSlotsCheckout(checkoutSessionId.parse(sessionId)))
}

// The password goes to Linkup and nowhere else: it is neither stored nor logged here.
export async function connectLinkedinAction(input: z.input<typeof linkedinConnectRequestSchema>): Promise<Result<ConnectOutcome>> {
    return runWithPaidApps('linkedin', 'connectLinkedinFailed', () => connectLinkedin(linkedinConnectRequestSchema.parse(input)))
}


export async function connectWhatsappAction(input: z.input<typeof whatsappConnectRequestSchema>): Promise<Result<ConnectOutcome>> {
    return runWithPaidApps('whatsapp', 'linkWhatsappFailed', () => connectWhatsapp(whatsappConnectRequestSchema.parse(input)))
}

export async function submitAppCheckpointAction(slug: AppSlug, connectionId: string, code?: string): Promise<Result<ConnectOutcome>> {
    return runWithPaidApps(slug, 'verifyCodeFailed', () => submitAppCheckpoint(slotAppSlug.parse(slug), id.parse(connectionId), z.string().trim().max(20).optional().parse(code)))
}

export async function resendAppCodeAction(slug: AppSlug, connectionId: string): Promise<Result<LinkupLinkCode | null>> {
    return runWithPaidApps(slug, 'sendNewCodeFailed', () => resendAppCode(slotAppSlug.parse(slug), id.parse(connectionId)))
}

export async function cancelAppConnectAction(slug: AppSlug, connectionId: string): Promise<Result<null>> {
    return runWithPaidApps(slug, 'cancelFailed', async () => {
        await cancelAppConnect(slotAppSlug.parse(slug), id.parse(connectionId))
        return null
    })
}

export async function disconnectAppConnectionAction(slug: AppSlug, connectionId: string): Promise<Result<null>> {
    return runWithPaidApps(slug, 'disconnectAccountFailed', async () => {
        await disconnectPaidAppAccount(slug, id.parse(connectionId))
        return null
    })
}

export async function getAgentAppAccountsAction(slug: AppSlug, agentId: string): Promise<Result<AgentAppAccount[]>> {
    return run(slug, 'loadCoworkerAccountFailed', () => getAgentAppAccounts(slug, agentRef.parse(agentId)))
}

// Picking an account is the coworker's whole sign-in for a paid app: its service goes active here.
export async function attachAgentToConnectionAction(slug: AppSlug, agentId: string, connectionId: string): Promise<Result<null>> {
    return run(slug, 'attachAccountFailed', async () => {
        await attachAgentToConnection(slotAppSlug.parse(slug), agentRef.parse(agentId), id.parse(connectionId))
        return null
    })
}

export async function detachAgentFromConnectionAction(slug: AppSlug, agentId: string, connectionId: string): Promise<Result<null>> {
    return run(slug, 'detachAccountFailed', async () => {
        await detachAgentFromConnection(slotAppSlug.parse(slug), agentRef.parse(agentId), id.parse(connectionId))
        return null
    })
}

export async function setAgentWakeEventsAction(slug: AppSlug, agentId: string, connectionId: string, events: string[]): Promise<Result<null>> {
    return run(slug, 'saveEventsFailed', async () => {
        await setAgentWakeEvents(appSlug.parse(slug), agentRef.parse(agentId), id.parse(connectionId), z.array(z.string()).max(10).parse(events))
        return null
    })
}

// --- Slack ---

export async function getSlackWorkspaceAction(): Promise<Result<SlackWorkspaceView>> {
    return run('slack', 'loadAppsFailed', getSlackWorkspace)
}

// The admin pastes what api.slack.com/apps shows: both tokens, or the refresh token alone.
export async function connectSlackWorkspaceAction(pasted: string): Promise<Result<{ teamId: string }>> {
    return runWithPaidApps('slack', 'connectionFailedRetry', async () => {
        const refreshToken = refreshTokenIn(z.string().max(2000).parse(pasted))
        if (!refreshToken) throw new AppActionError('refused', 'slackTokenRefused')
        return connectSlackWorkspace(refreshToken)
    })
}

export async function addCoworkerToSlackAction(agentId: string): Promise<Result<AddToSlackOutcome>> {
    return runWithPaidApps('slack', 'connectionFailedRetry', () => addCoworkerToSlack(id.parse(agentId)))
}

// --- Microsoft Teams ---

// Its links open Microsoft's sign-in for the workspace, so they go to those who may use it.
export async function getTeamsSetupAction(): Promise<Result<TeamsSetup>> {
    return runWithPaidApps('teams', 'loadAppsFailed', getTeamsSetup)
}

export async function disconnectTeamsAction(): Promise<Result<null>> {
    return runWithPaidApps('teams', 'disconnectAccountFailed', async () => {
        await disconnectTeams()
        return null
    })
}

export async function addCoworkerToTeamsAction(agentId: string): Promise<Result<{ connectionId: string }>> {
    return runWithPaidApps('teams', 'connectionFailedRetry', () => addCoworkerToTeams(id.parse(agentId)))
}

// --- Telegram ---

// The person pastes what @BotFather showed: the token alone, or the whole message around it.
export async function addCoworkerToTelegramAction(agentId: string, pasted: string): Promise<Result<AddToTelegramOutcome>> {
    return runWithPaidApps('telegram', 'connectionFailedRetry', () => addCoworkerToTelegram(id.parse(agentId), z.string().max(4000).parse(pasted)))
}

export async function removeCoworkerFromSlackAction(connectionId: string): Promise<Result<null>> {
    return runWithPaidApps('slack', 'disconnectAccountFailed', async () => {
        await removeCoworkerFromSlack(id.parse(connectionId))
        return null
    })
}

// Who answers on a WhatsApp number, sender by sender: a setting of the number, so an admin's.

export async function getSenderRoutingAction(connectionId: string): Promise<Result<SenderRoutingView>> {
    return runWithPaidApps('whatsapp', 'loadSenderRoutesFailed', () => getSenderRouting(id.parse(connectionId)))
}

export async function addSenderRouteAction(connectionId: string, input: z.input<typeof whatsappSenderRouteRequestSchema>): Promise<Result<SenderRoutingView>> {
    return runWithPaidApps('whatsapp', 'saveSenderRoutesFailed', () => {
        const route = whatsappSenderRouteRequestSchema.parse(input)
        return addSenderRoute(id.parse(connectionId), { ...route, name: route.name || null })
    })
}

export async function setSenderRouteAgentAction(routeId: string, agentId: string): Promise<Result<SenderRoutingView>> {
    return runWithPaidApps('whatsapp', 'saveSenderRoutesFailed', () => setSenderRouteAgent(id.parse(routeId), id.parse(agentId)))
}

export async function removeSenderRouteAction(routeId: string): Promise<Result<SenderRoutingView>> {
    return runWithPaidApps('whatsapp', 'saveSenderRoutesFailed', () => removeSenderRoute(id.parse(routeId)))
}

export async function setUnlistedRouteAction(connectionId: string, unlisted: UnlistedRoute): Promise<Result<SenderRoutingView>> {
    return runWithPaidApps('whatsapp', 'saveSenderRoutesFailed', () => setUnlistedRoute(id.parse(connectionId), whatsappUnlistedRouteSchema.parse(unlisted)))
}

// What a coworker reads on a WhatsApp number and whether it may reply: a setting of the number too.
const chatAccessSchema = z.object({
    chats: z.array(z.string().trim().min(1).max(120)).max(MAX_ALLOWED_CHATS).nullable(),
    hidden: z.array(z.string().trim().min(1).max(120)).max(MAX_ALLOWED_CHATS),
    keywords: z.array(z.string().max(MAX_KEYWORD_LENGTH)).max(MAX_KEYWORDS * 2),
    types: z.array(z.enum(MESSAGE_TYPES)),
    readOnly: z.boolean(),
})

export async function getWhatsappChatsAction(connectionId: string): Promise<Result<WhatsappChat[]>> {
    return runWithPaidApps('whatsapp', 'loadWhatsappChatsFailed', () => getWhatsappChats(id.parse(connectionId)))
}

export async function setChatAccessAction(connectionId: string, agentId: string, access: WhatsappChatAccess): Promise<Result<SenderRoutingView>> {
    return runWithPaidApps('whatsapp', 'saveSenderRoutesFailed', () => setChatAccess(id.parse(connectionId), id.parse(agentId), chatAccessSchema.parse(access)))
}
