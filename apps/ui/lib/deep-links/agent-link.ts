import { MESSAGE_LINK_PARAM, SESSION_LINK_PARAM } from '@rerun/contracts'
import { AGENT_FOCUS_TABS, type AgentFocusTab } from '@/lib/board/types'

// `message`: a link copied from a message of a conversation, which opens that conversation on that message.
export type AgentLink =
    | { kind: 'message'; agentId: string; sessionId: string; messageId: string | undefined }
    | { kind: 'tab'; agentId: string; tab: AgentFocusTab }

export function agentLinkOf(params: Pick<URLSearchParams, 'get'>): AgentLink | null {
    const agentId = params.get('agent')
    if (!agentId) return null
    const sessionId = params.get(SESSION_LINK_PARAM)
    if (sessionId) return { kind: 'message', agentId, sessionId, messageId: params.get(MESSAGE_LINK_PARAM) ?? undefined }
    const tab = params.get('tab')
    return { kind: 'tab', agentId, tab: AGENT_FOCUS_TABS.includes(tab as AgentFocusTab) ? (tab as AgentFocusTab) : 'chat' }
}
