import { stripBridgePrefix } from '@rerun/contracts'
import { isToolUIPart, type UIMessage } from 'ai'

export type LiveTool = { name: string; input: unknown }

// The tool the coworker is calling right now, or null once it is back to talking.
export function liveToolOf(message: UIMessage): LiveTool | null {
    const part = message.parts.findLast(candidate => !candidate.type.startsWith('data-'))
    if (!part || !isToolUIPart(part) || (part.state !== 'input-streaming' && part.state !== 'input-available')) return null
    return { name: stripBridgePrefix('toolName' in part ? part.toolName : part.type.slice('tool-'.length)), input: part.input }
}
