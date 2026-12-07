import type { ModelMessage } from 'ai'
import { COMPACTION_CHARS_PER_TOKEN } from './config.js'
import { messageChars } from './estimate.js'

export function tailStartIndex(messages: ModelMessage[], tailTokenBudget: number, charsPerToken = COMPACTION_CHARS_PER_TOKEN): number {
    let tokens = 0
    let index = messages.length
    for (let i = messages.length - 1; i >= 0; i--) {
        tokens += Math.ceil(messageChars(messages[i]) / charsPerToken)
        if (tokens > tailTokenBudget) break
        index = i
    }
    return index
}
