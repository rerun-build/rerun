import { messageText, stripBridgePrefix } from '@rerun/contracts'
import { isTextUIPart, isToolUIPart, type UIMessage } from 'ai'

// The answer to the message a turn sent, once the stream holds it.
export function replyTo(messages: readonly UIMessage[], sent: string): UIMessage | undefined {
    const asked = messages.findLastIndex(message => message.role === 'user')
    if (asked < 0 || messageText(messages[asked]!) !== sent) return undefined
    return messages.slice(asked + 1).findLast(message => message.role === 'assistant')
}

// A text part the model has closed ends its sentence even without a terminator: what comes next is
// a tool call, and the announcement before it has to be said now.
export function replyText(message: UIMessage): string {
    return message.parts.map(part => (isTextUIPart(part) ? part.text + (part.state === 'done' ? '\n' : '') : '')).join('')
}

export type LiveTool = { name: string; input: unknown }

// The tool the coworker is calling right now, or null once it is back to talking.
export function liveToolOf(message: UIMessage): LiveTool | null {
    const part = message.parts.findLast(candidate => !candidate.type.startsWith('data-'))
    if (!part || !isToolUIPart(part) || (part.state !== 'input-streaming' && part.state !== 'input-available')) return null
    return { name: stripBridgePrefix('toolName' in part ? part.toolName : part.type.slice('tool-'.length)), input: part.input }
}
