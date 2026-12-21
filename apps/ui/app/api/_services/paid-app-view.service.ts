import 'server-only'

import { paidAppFlag } from '@rerun/cloud/apps.server'
import { agentAddress, type PaidAppConnectOutcome, type PaidAppLinkCode, type PaidAppView, type WhatsappRouting } from '@rerun/contracts'

import { refuseManagedSession } from '@/app/api/_auth/managed-workspace'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { contextCan } from '@/app/api/_auth/permissions'
import { AppActionError, getAppsOverview } from '@/app/api/_services/apps.service'
import type { SenderRoutingView } from '@/app/api/_services/sender-routes.service'
import { getSlackWorkspace } from '@/app/api/_services/slack-apps.service'
import { appInfo } from '@/lib/apps/catalog'
import type { LinkupLinkCode } from '@/lib/apps/linkup/client'
import { isOrganizationAppSlug, type AppSlug, type ConnectOutcome } from '@/lib/apps/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

// A paid app moves money and logs into somebody's account: every call checks the app is open on this
// server, whichever client makes it.
export async function assertPaidAppOffered(slug: AppSlug): Promise<void> {
    // A client workspace uses the apps its organization gives it accounts of, and never buys one.
    if (!isOrganizationAppSlug(slug)) await refuseManagedSession()
    if (!(await paidAppFlag(slug))) throw new AppActionError('not_entitled', 'appNotAvailableYet', { app: appInfo(slug).name })
}

// The paid app as the phone reads it: the accounts of the workspace and what it may connect next.
export async function getPaidAppView(ctx: WorkspaceContext, slug: AppSlug): Promise<PaidAppView> {
    await assertPaidAppOffered(slug)
    const [overview, slack] = await Promise.all([getAppsOverview(slug), slug === 'slack' ? getSlackWorkspace() : Promise.resolve(null)])
    const addressOf = await agentAddresses(overview.connections.flatMap(connection => connection.agents.map(agent => agent.id)))
    return {
        app: slug,
        name: overview.name,
        subscribed: overview.subscribed,
        managed: overview.managed,
        paused: overview.paused,
        allowance: overview.allowance,
        trialEndsAt: overview.subscriberTrialEndsAt,
        canConnect: contextCan(ctx, 'apps.paid'),
        connections: overview.connections.flatMap(connection =>
            connection.status === 'deleted' ? [] : [{ id: connection.id, label: connection.label, status: connection.status, agents: connection.agents.map(agent => ({ ...agent, id: addressOf(agent.id) })) }],
        ),
        slack: slack ? { teamName: slack.teamName, tokenReady: slack.tokenReady } : null,
    }
}

// The phone calls each coworker by the id it reaches it by: the Chief of Staff by its address.
async function agentAddresses(agentIds: string[]): Promise<(agentId: string) => string> {
    if (agentIds.length === 0) return agentId => agentId
    const { data } = await selectMany(createServiceRoleClient(), 'agents', ['id', 'kind'] as const, { id: [...new Set(agentIds)] })
    const rowOf = new Map((data ?? []).map(agent => [agent.id, agent]))
    return agentId => {
        const agent = rowOf.get(agentId)
        return agent ? agentAddress(agent) : agentId
    }
}

// The phone links WhatsApp with the pairing code alone: the QR image stays on the web.
function linkCodeView(link: LinkupLinkCode | null): PaidAppLinkCode | null {
    return link ? { pairingCode: link.pairingCode, expiresInSeconds: link.expiresInSeconds } : null
}

export function connectOutcomeView(outcome: ConnectOutcome): PaidAppConnectOutcome {
    if (outcome.status === 'connected') return outcome
    return { status: 'checkpoint', connectionId: outcome.connectionId, checkpointType: outcome.checkpointType, sentTo: outcome.sentTo, link: linkCodeView(outcome.link) }
}

export function newCodeView(link: LinkupLinkCode | null): { link: PaidAppLinkCode | null } {
    return { link: linkCodeView(link) }
}

// Who answers on the number: what each coworker reads of it stays a setting of the web.
export function whatsappRoutingView(view: SenderRoutingView): WhatsappRouting {
    return { connectionId: view.connectionId, label: view.label, senders: view.senders, unlisted: view.unlisted, coworkers: view.coworkers }
}
