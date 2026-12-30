import { joinLines } from './chat-hitl-computer.js'
import { stripBridgePrefix, toolNameOf } from './chat-tool-name.js'
import { messageText } from './message-text.js'
import { isPaidDataTool, PAID_DATA_CATALOG_TOOL, PAID_DATA_READ_TOOL } from './paid-data.js'

// A spend request is the coworker asking to spend Rerun credit on paid data, priced by the hub.
export type SpendRequest = { purpose: string; soFar?: string }

export type SpendDecision = { purpose: string; decision: 'approved' | 'declined'; always?: boolean }

export function pendingSpend(input: Record<string, unknown>): SpendRequest {
    const purpose = typeof input.purpose === 'string' && input.purpose.trim() ? input.purpose : 'Use paid data'
    return typeof input.soFar === 'string' && input.soFar.trim() ? { purpose, soFar: input.soFar } : { purpose }
}

const SPEND_ALWAYS_LINE = 'Always allowed: paid data tools no longer ask for this coworker.'
const SPEND_APPROVED_NEXT = 'Go on with the paid calls you planned, and stay close to the estimate.'
const SPEND_DECLINED_NEXT = 'Do not call any paid data tool for this. Go on with the free tools if they can do part of it, or ask me what to change.'

export function serializeSpendDecision({ purpose, decision, always }: SpendDecision): string {
    const head = `Spend decision: **${decision === 'approved' ? 'APPROVED' : 'DECLINED'}** — ${joinLines(purpose)}`
    if (decision === 'declined') return `${head}\n\n${SPEND_DECLINED_NEXT}`
    return `${head}${always ? `\n${SPEND_ALWAYS_LINE}` : ''}\n\n${SPEND_APPROVED_NEXT}`
}

// A decline written between 14 and 22 October 2026 could carry a reason, up to the blank line before
// the closing instruction: still read as a decline, the reason left out.
const SPEND_RESULT = /^Spend decision: \*\*(APPROVED|DECLINED)\*\* — ([^\n]*)(?:\nReason: [\s\S]*?)?(\nAlways allowed: paid data tools no longer ask for this coworker\.)?\n\n(?:Go on with the paid calls|Do not call any paid data tool)/

export function parseSpendDecision(text: string): SpendDecision | null {
    const match = SPEND_RESULT.exec(text.trim())
    if (!match) return null
    const [, status, purpose, always] = match
    if (status === 'DECLINED') return { purpose, decision: 'declined' }
    return always ? { purpose, decision: 'approved', always: true } : { purpose, decision: 'approved' }
}

function isSpendingStep(toolName: string): boolean {
    return stripBridgePrefix(toolName) === 'request_spend' || isPaidDataTool(toolName) || toolName === PAID_DATA_CATALOG_TOOL || toolName === PAID_DATA_READ_TOOL
}

// The transcript as a workspace whose organization closed the credits reads it: neither the requests to
// spend them, what was answered to one, nor the paid data they bought.
export function withoutSpending<M extends { role: string; parts: readonly { type: string }[] }>(messages: readonly M[]): M[] {
    return messages.flatMap(message => {
        if (message.role === 'user') return parseSpendDecision(messageText(message)) ? [] : [message]
        const parts = message.parts.filter(part => !isSpendingStep(toolNameOf(part)))
        return parts.length === message.parts.length ? [message] : [{ ...message, parts }]
    })
}
