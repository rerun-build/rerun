import { pendingComputerAccess, screenAppName, type MessageAuthor } from '@rerun/contracts'
import type { LoadedAgent } from '../../agents/types.js'
import { decodeJsonString } from '../../lib/json.js'
import { logger } from '../../lib/logger.js'
import { approvalSummary, secretSummary, takeoverSummary, type PendingHitl } from '../../tools/builtin/hitl.js'
import type { SkillProposalNotice } from '../context.js'
import { authorMetadata, sendNotification, type NotificationKind } from '../notify.js'

function questionSummary(input: Record<string, unknown> | undefined): string {
    const questions = decodeJsonString(input?.questions) as Array<{ question?: unknown }> | undefined
    if (Array.isArray(questions) && questions.length > 0) {
        const first = String(questions[0]?.question ?? 'The coworker has a question')
        return questions.length > 1 ? `${first} (+${questions.length - 1} more)` : first
    }
    return String(input?.question ?? 'The coworker has a question')
}

function serviceSummary(input: Record<string, unknown> | undefined): string {
    const services = decodeJsonString(input?.services) as Array<{ slug?: unknown }> | undefined
    if (Array.isArray(services) && services.length > 0) {
        const first = String(services[0]?.slug ?? 'an app')
        return services.length > 1 ? `Set up ${first} (+${services.length - 1} more)` : `Set up ${first}`
    }
    return 'Set up an app'
}

function computerAccessSummary(input: Record<string, unknown> | undefined): string {
    const { computer, commands, window, mcp } = pendingComputerAccess(input ?? {})
    if (mcp) return `Start ${mcp} on #${computer}`
    if (window) return `Use ${screenAppName(window.app)} on #${computer}`
    const first = commands[0]
    if (!first) return `Wants to use #${computer}`
    const shown = first.length > 80 ? `${first.slice(0, 80)}…` : first
    return commands.length > 1 ? `Run on #${computer}: ${shown} (+${commands.length - 1} more)` : `Run on #${computer}: ${shown}`
}

function hitlKind(toolName: string): NotificationKind {
    if (toolName === 'ask_user') return 'question'
    // A secret request is a connector to finish setting up, from the user's point of view.
    if (toolName === 'suggest_service' || toolName === 'request_secret' || toolName === 'request_mcp_sign_in') return 'connector'
    return 'approval'
}

function hitlMessage(toolName: string, input: Record<string, unknown> | undefined): string {
    if (toolName === 'ask_user') return questionSummary(input)
    if (toolName === 'suggest_service') return serviceSummary(input)
    if (toolName === 'request_secret') return secretSummary(input)
    if (toolName === 'request_mcp_sign_in') return `Sign in to ${String(input?.name ?? 'an MCP server')}`
    if (toolName === 'request_takeover') return takeoverSummary(input)
    if (toolName === 'request_spend') return typeof input?.purpose === 'string' && input.purpose.trim() ? input.purpose : 'Approve a paid data spend'
    if (toolName === 'request_computer_access') return computerAccessSummary(input)
    if (toolName === 'request_computer_link') return typeof input?.reason === 'string' && input.reason.trim() ? `Link your computer: ${input.reason.trim()}` : 'Link your computer'
    if (toolName === 'request_health_data') return typeof input?.reason === 'string' && input.reason.trim() ? `Share your health data: ${input.reason.trim()}` : 'Share your health data'
    if (toolName === 'request_feature') return typeof input?.title === 'string' && input.title.trim() ? `Send to the Rerun team: ${input.title.trim()}` : 'Send a request to the Rerun team'
    return approvalSummary(input)
}

export async function emitHitlEvent(agent: LoadedAgent, sessionId: string, runId: string, pending: PendingHitl, author: MessageAuthor | undefined): Promise<void> {
    const kind = hitlKind(pending.toolName)
    const input = pending.input as Record<string, unknown> | undefined
    const message = hitlMessage(pending.toolName, input)
    await sendNotification({ event: 'agent.notification', kind, agentId: agent.id, sessionId, runId, message, metadata: { toolCallId: pending.toolCallId, toolName: pending.toolName, input: pending.input, ...authorMetadata(author) } }).catch(err => logger.warn({ err, agent: agent.id, run: runId }, 'notification failed'))
}

// The proposal never pauses the run, so it is announced after the terminal event: sent first, the
// run's `done` would put the conversation back to idle right behind it.
export async function emitSkillProposalEvent(agent: LoadedAgent, sessionId: string, runId: string, notice: SkillProposalNotice, author: MessageAuthor | undefined): Promise<void> {
    const message = notice.mode === 'edit' ? `Wants to update a skill: ${notice.title}` : `Wants to save a new skill: ${notice.title}`
    await sendNotification({ event: 'agent.notification', kind: 'approval', agentId: agent.id, sessionId, runId, message, metadata: { toolName: 'skill_propose', proposalId: notice.proposalId, ...authorMetadata(author) } }).catch(err => logger.warn({ err, agent: agent.id, run: runId }, 'notification failed'))
}
