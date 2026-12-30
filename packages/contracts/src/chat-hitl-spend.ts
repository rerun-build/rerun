import { hitlKindOf, parseSpendDecision } from './chat-hitl.js'
import { toolNameOf } from './chat-tool-name.js'
import { messageText } from './message-text.js'
import { isPaidDataTool, PAID_DATA_CATALOG_TOOL, PAID_DATA_READ_TOOL } from './paid-data.js'

function isSpendingStep(toolName: string): boolean {
    return hitlKindOf(toolName) === 'spend' || isPaidDataTool(toolName) || toolName === PAID_DATA_CATALOG_TOOL || toolName === PAID_DATA_READ_TOOL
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
