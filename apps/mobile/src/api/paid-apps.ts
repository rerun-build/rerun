import { mobileApi, PAID_APP_REFUSALS, type LinkedinConnectRequest, type PaidAppConnectOutcome, type PaidAppLinkCode, type PaidAppRefusal, type PaidAppSlug, type PaidAppView, type TeamsSetup, type TelegramBotAdded, type WhatsappRouting, type WhatsappUnlistedRoute } from '@rerun/contracts'

import { ApiError, hub, type Caller } from '@/api/client'

export type { PaidAppConnectOutcome, PaidAppSlug, PaidAppView, TeamsSetup, WhatsappRouting }

// The paid apps (LinkedIn Pro, WhatsApp Pro, Slack, Teams, Telegram): the workspace's accounts, a
// sign-in and its steps, who answers on a WhatsApp number, the customer's Slack or Microsoft 365, a coworker's Telegram
// bot, the coworkers an account is lent to.
export function readPaidApp(caller: Caller, app: PaidAppSlug): Promise<PaidAppView> {
    return hub(mobileApi.getPaidApp, { ...caller, params: { app } })
}

export function signInToLinkedin(caller: Caller, request: LinkedinConnectRequest): Promise<PaidAppConnectOutcome> {
    return hub(mobileApi.connectPaidAppAccount, { ...caller, params: { app: 'linkedin' }, body: request })
}

// WhatsApp links with the pairing code: the QR code would be on the very phone that scans it.
export function linkWhatsapp(caller: Caller, phoneNumber: string, connectionId?: string): Promise<PaidAppConnectOutcome> {
    return hub(mobileApi.connectPaidAppAccount, { ...caller, params: { app: 'whatsapp' }, body: { phoneNumber, pairingCode: true, ...(connectionId ? { connectionId } : {}) } })
}

export function checkPaidAppSignIn(caller: Caller, app: PaidAppSlug, connectionId: string, code?: string): Promise<PaidAppConnectOutcome> {
    return hub(mobileApi.checkPaidAppSignIn, { ...caller, params: { app, id: connectionId }, body: code ? { code } : {} })
}

export async function cancelPaidAppSignIn(caller: Caller, app: PaidAppSlug, connectionId: string): Promise<void> {
    await hub(mobileApi.cancelPaidAppSignIn, { ...caller, params: { app, id: connectionId } })
}

export async function resendPaidAppCode(caller: Caller, app: PaidAppSlug, connectionId: string): Promise<PaidAppLinkCode | null> {
    return (await hub(mobileApi.resendPaidAppCode, { ...caller, params: { app, id: connectionId } })).link
}

export async function disconnectPaidAppAccount(caller: Caller, app: PaidAppSlug, connectionId: string): Promise<void> {
    await hub(mobileApi.disconnectPaidAppAccount, { ...caller, params: { app, id: connectionId } })
}

export function readWhatsappRouting(caller: Caller, connectionId: string): Promise<WhatsappRouting> {
    return hub(mobileApi.getWhatsappRouting, { ...caller, params: { app: 'whatsapp', id: connectionId } })
}

export function setWhatsappUnlisted(caller: Caller, connectionId: string, unlisted: WhatsappUnlistedRoute): Promise<WhatsappRouting> {
    return hub(mobileApi.setWhatsappUnlisted, { ...caller, params: { app: 'whatsapp', id: connectionId }, body: unlisted })
}

export function addWhatsappSender(caller: Caller, connectionId: string, sender: { number: string; name: string | null; agentId: string }): Promise<WhatsappRouting> {
    return hub(mobileApi.addWhatsappSender, { ...caller, params: { app: 'whatsapp', id: connectionId }, body: sender })
}

export function setWhatsappSenderAgent(caller: Caller, connectionId: string, routeId: string, agentId: string): Promise<WhatsappRouting> {
    return hub(mobileApi.setWhatsappSenderAgent, { ...caller, params: { app: 'whatsapp', id: connectionId, routeId }, body: { agentId } })
}

export function removeWhatsappSender(caller: Caller, connectionId: string, routeId: string): Promise<WhatsappRouting> {
    return hub(mobileApi.removeWhatsappSender, { ...caller, params: { app: 'whatsapp', id: connectionId, routeId } })
}

export async function connectSlackWorkspace(caller: Caller, pasted: string): Promise<void> {
    await hub(mobileApi.connectSlackWorkspace, { ...caller, params: { app: 'slack' }, body: { pasted } })
}

export function addCoworkerToSlack(caller: Caller, agentId: string): Promise<{ connectionId: string; authorizeUrl: string }> {
    return hub(mobileApi.addCoworkerToSlack, { ...caller, params: { id: agentId, app: 'slack' } })
}

export function readTeamsSetup(caller: Caller): Promise<TeamsSetup> {
    return hub(mobileApi.getTeamsSetup, { ...caller, params: { app: 'teams' } })
}

export async function disconnectTeams(caller: Caller): Promise<void> {
    await hub(mobileApi.disconnectTeams, { ...caller, params: { app: 'teams' } })
}

export async function addCoworkerToTeams(caller: Caller, agentId: string): Promise<void> {
    await hub(mobileApi.addCoworkerToTeams, { ...caller, params: { id: agentId, app: 'teams' } })
}

// The token @BotFather gave: the bot becomes the coworker's, or replaces the one whose token was revoked.
export function addTelegramBot(caller: Caller, agentId: string, token: string): Promise<TelegramBotAdded> {
    return hub(mobileApi.addTelegramBot, { ...caller, params: { id: agentId, app: 'telegram' }, body: { token } })
}

export async function lendPaidAppAccount(caller: Caller, app: PaidAppSlug, agentId: string, connectionId: string): Promise<void> {
    await hub(mobileApi.lendPaidAppAccount, { ...caller, params: { id: agentId, app, connectionId } })
}

export async function takeBackPaidAppAccount(caller: Caller, app: PaidAppSlug, agentId: string, connectionId: string): Promise<void> {
    await hub(mobileApi.takeBackPaidAppAccount, { ...caller, params: { id: agentId, app, connectionId } })
}

// Why the hub turned a step down (a slot to buy, a plan to take), beside the sentence it reads out.
export function paidAppRefusalOf(err: unknown): PaidAppRefusal | null {
    if (!(err instanceof ApiError) || err.status !== 422 || !err.body || typeof err.body !== 'object') return null
    const reason = (err.body as { reason?: unknown }).reason
    return (PAID_APP_REFUSALS as readonly unknown[]).includes(reason) ? (reason as PaidAppRefusal) : null
}
